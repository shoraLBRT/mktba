using System.Globalization;
using Mktba.Application.Exceptions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Application.DTOs;
using Mktba.Application.Resources;
using Mktba.Application.Services.Ai;
using Mktba.Domain.Entities;
using Mktba.Infrastructure.Repositories;
using Mktba.Infrastructure.UnitOfWork;

namespace Mktba.Application.Services
{
    public class AdminService
    {
        private readonly ArticleRepository _articleRepository;
        private readonly ParagraphRepository _paragraphRepository;
        private readonly AiProviderSettingsRepository _aiProviderSettingsRepository;
        private readonly IUnitOfWork _unitOfWork;
        private readonly IAiChatClient _aiChatClient;
        private readonly ILogger<AdminService> _logger;
        private readonly AdminAiOptions _aiOptions;
        private readonly AuditLogRepository _auditLog;
        private readonly TimeProvider _clock;

        public AdminService(
            ArticleRepository articleRepository,
            ParagraphRepository paragraphRepository,
            AiProviderSettingsRepository aiProviderSettingsRepository,
            IUnitOfWork unitOfWork,
            IAiChatClient aiChatClient,
            IOptions<AdminOptions> adminOptions,
            ILogger<AdminService> logger,
            AuditLogRepository auditLog,
            TimeProvider clock)
        {
            _auditLog = auditLog;
            _clock = clock;
            _articleRepository = articleRepository;
            _paragraphRepository = paragraphRepository;
            _aiProviderSettingsRepository = aiProviderSettingsRepository;
            _unitOfWork = unitOfWork;
            _aiChatClient = aiChatClient;
            _logger = logger;
            _aiOptions = adminOptions.Value.Ai;
        }

        public async Task<AdminCleanupResultDto> CleanupDemoDataAsync(int? actorId, CancellationToken cancellationToken = default)
        {
            var articleCount = await _articleRepository.CountAsync(cancellationToken);
            var paragraphCount = await _paragraphRepository.CountAsync(cancellationToken);

            await _unitOfWork.BeginTransactionAsync();
            try
            {
                await _paragraphRepository.DeleteAllAsync(cancellationToken);
                await _articleRepository.NullifyAllParentIdsAsync(cancellationToken);
                await _articleRepository.DeleteAllAsync(cancellationToken);

                // The one trace of who emptied the site: the articles and their history are gone.
                _auditLog.Add(DirectoryAudit.Entry(
                    AuditAction.ContentDeleted, actorId, _clock.GetUtcNow().UtcDateTime, articleCount.ToString(CultureInfo.InvariantCulture)));
                await _unitOfWork.CommitAsync();
            }
            catch
            {
                await _unitOfWork.RollbackAsync();
                throw;
            }

            _logger.LogWarning(
                "Admin cleanup executed. Deleted Articles: {ArticleCount}, Paragraphs: {ParagraphCount}",
                articleCount,
                paragraphCount);

            return new AdminCleanupResultDto
            {
                DeletedArticles = articleCount,
                DeletedParagraphs = paragraphCount,
                Message = "Cleanup completed"
            };
        }

        public async Task<AiProviderSettingsDto> GetAiSettingsAsync(CancellationToken cancellationToken = default)
        {
            var settings = await GetOrCreateAiSettingsAsync(cancellationToken);
            return ToResponse(settings);
        }

        public async Task<ServiceResult<AiProviderSettingsDto>> UpdateAiSettingsAsync(
            UpdateAiProviderSettingsDto request,
            CancellationToken cancellationToken = default)
        {
            if (string.IsNullOrWhiteSpace(request.BaseUrl) || string.IsNullOrWhiteSpace(request.Model))
            {
                return ServiceResult<AiProviderSettingsDto>.Failure(AppErrors.AiSettingsIncomplete);
            }

            if (!Uri.TryCreate(request.BaseUrl.Trim(), UriKind.Absolute, out var baseUrl)
                || (baseUrl.Scheme != Uri.UriSchemeHttps && baseUrl.Scheme != Uri.UriSchemeHttp)
                || baseUrl.UserInfo.Length > 0)
            {
                return ServiceResult<AiProviderSettingsDto>.Failure(AppErrors.AiBaseUrlInvalid);
            }

            var settings = await GetOrCreateAiSettingsAsync(cancellationToken);
            // The stored key is never shown, so it must not be sendable to a host its owner did not mean it for.
            if (!string.IsNullOrWhiteSpace(settings.ApiKey) && string.IsNullOrWhiteSpace(request.ApiKey)
                && !HasOrigin(settings.BaseUrl, baseUrl))
            {
                return ServiceResult<AiProviderSettingsDto>.Failure(AppErrors.AiApiKeyRequiredForNewAddress);
            }

            settings.BaseUrl = request.BaseUrl.Trim().TrimEnd('/');
            settings.Model = request.Model.Trim();
            settings.IsEnabled = request.IsEnabled;

            if (!string.IsNullOrWhiteSpace(request.ApiKey))
            {
                settings.ApiKey = request.ApiKey.Trim();
            }

            if (request.MarkdownStylingSystemPrompt != null)
            {
                settings.MarkdownStylingSystemPrompt = request.MarkdownStylingSystemPrompt.Trim();
            }

            await _aiProviderSettingsRepository.SaveChangesAsync();
            return ServiceResult<AiProviderSettingsDto>.Success(ToResponse(settings));
        }

        public async Task<AiProviderSettingsDto> ResetAiSettingsAsync(CancellationToken cancellationToken = default)
        {
            var settings = await GetOrCreateAiSettingsAsync(cancellationToken);
            var defaults = new AiProviderSettings();

            settings.BaseUrl = defaults.BaseUrl;
            settings.Model = defaults.Model;
            settings.ApiKey = defaults.ApiKey;
            settings.IsEnabled = defaults.IsEnabled;
            settings.MarkdownStylingSystemPrompt = defaults.MarkdownStylingSystemPrompt;

            await _aiProviderSettingsRepository.SaveChangesAsync();
            return ToResponse(settings);
        }

        public async Task<ServiceResult<AiStyleResponseDto>> StyleMarkdownAsync(string text, CancellationToken cancellationToken = default)
        {
            if (string.IsNullOrWhiteSpace(text))
            {
                return ServiceResult<AiStyleResponseDto>.Failure(AppErrors.AiTextRequired);
            }

            var settings = await GetOrCreateAiSettingsAsync(cancellationToken);
            var styleResult = await TryStyleTextWithProviderAsync(text, settings, cancellationToken);

            if (!styleResult.IsSuccess)
            {
                return ServiceResult<AiStyleResponseDto>.Failure(styleResult.Error);
            }

            return ServiceResult<AiStyleResponseDto>.Success(new AiStyleResponseDto
            {
                StyledText = styleResult.Text
            });
        }

        public async Task<ServiceResult<AiConnectionCheckResultDto>> CheckAiConnectionAsync(CancellationToken cancellationToken = default)
        {
            var settings = await GetOrCreateAiSettingsAsync(cancellationToken);
            var styleResult = await TryStyleTextWithProviderAsync(AdminMessages.AiConnectionTestText, settings, cancellationToken);

            if (!styleResult.IsSuccess)
            {
                return ServiceResult<AiConnectionCheckResultDto>.Failure(styleResult.Error);
            }

            return ServiceResult<AiConnectionCheckResultDto>.Success(new AiConnectionCheckResultDto
            {
                Message = AdminMessages.ConnectionSuccessMessage,
                StyledText = styleResult.Text
            });
        }

        /// <summary>
        /// E-17 (#147): opens the AI's streamed answer for one text. The provider's settings are
        /// checked first, so a missing or disabled provider is refused before anything is sent.
        /// </summary>
        public async Task<ServiceResult<IAsyncEnumerable<string>>> OpenStyleStreamAsync(string text, CancellationToken cancellationToken = default)
        {
            if (string.IsNullOrWhiteSpace(text))
            {
                return ServiceResult<IAsyncEnumerable<string>>.Failure(AppErrors.AiTextRequired);
            }

            var settings = await GetOrCreateAiSettingsAsync(cancellationToken);
            var refusal = RefuseUnusableProvider(settings);
            if (refusal is not null)
            {
                return ServiceResult<IAsyncEnumerable<string>>.Failure(refusal);
            }

            var stream = await _aiChatClient.OpenStreamAsync(BuildChatRequest(settings, text), cancellationToken);
            return stream.IsSuccess
                ? ServiceResult<IAsyncEnumerable<string>>.Success(stream.Chunks)
                : ServiceResult<IAsyncEnumerable<string>>.Failure(stream.Error);
        }

        private async Task<AiChatCompletion> TryStyleTextWithProviderAsync(
            string text,
            AiProviderSettings settings,
            CancellationToken cancellationToken)
        {
            var refusal = RefuseUnusableProvider(settings);
            return refusal is not null
                ? AiChatCompletion.Failure(refusal)
                : await _aiChatClient.CompleteAsync(BuildChatRequest(settings, text), cancellationToken);
        }

        private static bool HasOrigin(string? address, Uri other)
            => Uri.TryCreate(address, UriKind.Absolute, out var uri)
                && uri.GetLeftPart(UriPartial.Authority) == other.GetLeftPart(UriPartial.Authority);

        private static AppError? RefuseUnusableProvider(AiProviderSettings settings)
        {
            if (!IsProviderConfigured(settings))
            {
                return AppErrors.AiProviderNotConfigured;
            }

            return settings.IsEnabled ? null : AppErrors.AiDisabled;
        }

        private AiChatRequest BuildChatRequest(AiProviderSettings settings, string text) => new(
            settings.BaseUrl,
            settings.ApiKey ?? string.Empty,
            settings.Model,
            _aiOptions.Temperature,
            ResolveMarkdownPrompt(settings),
            text);

        private string ResolveMarkdownPrompt(AiProviderSettings settings)
        {
            if (!string.IsNullOrWhiteSpace(settings.MarkdownStylingSystemPrompt))
            {
                return settings.MarkdownStylingSystemPrompt;
            }

            if (!string.IsNullOrWhiteSpace(_aiOptions.MarkdownStylingSystemPrompt))
            {
                return _aiOptions.MarkdownStylingSystemPrompt;
            }

            return AdminMessages.DefaultMarkdownStylingSystemPrompt;
        }

        private async Task<AiProviderSettings> GetOrCreateAiSettingsAsync(CancellationToken cancellationToken)
        {
            var settings = await _aiProviderSettingsRepository.GetSettingsAsync(cancellationToken);
            if (settings is not null)
            {
                return settings;
            }

            settings = new AiProviderSettings();
            await _aiProviderSettingsRepository.AddAsync(settings);
            await _aiProviderSettingsRepository.SaveChangesAsync();
            return settings;
        }

        private static AiProviderSettingsDto ToResponse(AiProviderSettings settings)
        {
            return new AiProviderSettingsDto
            {
                BaseUrl = settings.BaseUrl,
                Model = settings.Model,
                IsEnabled = settings.IsEnabled,
                HasApiKey = !string.IsNullOrWhiteSpace(settings.ApiKey),
                IsConfigured = IsProviderConfigured(settings),
                MarkdownStylingSystemPrompt = settings.MarkdownStylingSystemPrompt
            };
        }

        /// <summary>
        /// A provider is configured only when an admin has set its base URL, model and API key;
        /// there is no default to fall back on (decision D8).
        /// </summary>
        internal static bool IsProviderConfigured(AiProviderSettings settings) =>
            !string.IsNullOrWhiteSpace(settings.BaseUrl)
            && !string.IsNullOrWhiteSpace(settings.Model)
            && !string.IsNullOrWhiteSpace(settings.ApiKey);

        public sealed record ServiceResult<T>(bool IsSuccess, T? Value, AppError? Error)
        {
            public static ServiceResult<T> Success(T value) => new(true, value, null);
            public static ServiceResult<T> Failure(AppError error) => new(false, default, error);
        }
    }
}
