using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Mktba.Application.Configuration;
using Mktba.Application.Services;
using Mktba.Application.Services.Accounts;
using Mktba.Application.Services.Ai;
using Mktba.Application.Services.Analytics;
using Mktba.Application.Services.Email;
using Mktba.Application.Services.Feedback;
using Mktba.Application.Services.IndexNow;
using Mktba.Application.Services.Notifications;
using Mktba.Application.Services.SearchVisibility;
using Mktba.Application.Services.Uploads;

namespace Mktba.Application
{
    public static class ApplicationServiceRegistration
    {
        public static IServiceCollection AddApplication(this IServiceCollection services)
        {
            services.AddScoped<ArticleService>();
            services.AddScoped<ParagraphService>();
            services.AddScoped<SchoolService>();
            services.AddScoped<SourceService>();
            services.AddScoped<TagService>();
            services.AddScoped<NavigationTreeService>();
            services.AddScoped<SitemapService>();
            services.AddScoped<RecentArticlesService>();
            services.AddScoped<ArticleFeedService>();
            services.AddScoped<PopularArticlesService>();
            services.AddScoped<AuthorArticlesService>();
            services.AddScoped<ArticleSearchService>();
            services.AddScoped<ISearchResultCounter>(provider => provider.GetRequiredService<ArticleSearchService>());
            services.AddScoped<ArticleContentService>();
            services.AddScoped<ArticleRevisionService>();
            services.AddScoped<ArticleDraftService>();
            services.AddSingleton<ArticleEditingPresence>();
            services.AddScoped<ArticleEditingService>();
            services.AddScoped<ArticleAuthorshipService>();
            services.TryAddSingleton(TimeProvider.System);
            services.AddScoped<AdminService>();
            // E-17 (#147): every AI call goes through IAiChatClient; Admin:Ai:UseFake (e2e) answers with the fake.
            services.AddScoped<IAiChatClient>(provider =>
                provider.GetRequiredService<IOptions<AdminOptions>>().Value.Ai.UseFake
                    ? new FakeAiChatClient(TimeSpan.FromMilliseconds(30))
                    : ActivatorUtilities.CreateInstance<OpenAiCompatibleChatClient>(provider));
            services.AddScoped<SiteSettingsService>();
            services.AddScoped<ContentTransferService>();
            services.AddScoped<SessionService>();
            services.AddScoped<AdminAuthService>();
            services.AddScoped<InviteService>();
            services.AddScoped<UserAdminService>();
            services.AddScoped<AuditLogService>();
            services.AddScoped<UserProfileService>();
            services.AddScoped<UserActivityService>();
            services.AddScoped<FeedbackService>();
            services.AddScoped<AnalyticsEventService>();
            services.AddScoped<AnalyticsAggregationService>();
            services.AddScoped<SiteAnalyticsService>();
            services.AddScoped<AuthorAnalyticsService>();
            services.AddScoped<ArticleAnalyticsService>();
            services.AddScoped<SearchAnalyticsService>();
            services.AddScoped<ContentAnalyticsService>();
            services.AddScoped<ImageUploadService>();
            services.AddScoped<UploadCleanupService>();
            services.AddScoped<Mktba.Application.Services.Verification.ScholarApplicationService>();
            services.AddScoped<Mktba.Application.Services.Verification.ScholarApplicationReviewService>();
            services.AddScoped<Mktba.Application.Services.Verification.ArticleReviewService>();
            services.AddScoped<Mktba.Application.Services.Verification.ArticleRemarkService>();
            services.AddScoped<Mktba.Application.Services.Comments.ArticleCommentService>();
            services.AddScoped<Mktba.Application.Services.Comments.CommentModerationService>();
            services.AddScoped<NotificationService>();
            services.AddScoped<NotificationEmailService>();
            services.AddScoped<ReaderAccountService>();
            services.AddScoped<AccountEmailService>();
            // V-09 (#125): the mail server when Email:Smtp and Email:SiteUrl are set, else the log.
            services.AddSingleton<IEmailSender>(provider => provider.GetRequiredService<IOptions<EmailOptions>>().Value.SendsThroughSmtp
                ? new SmtpEmailSender(provider.GetRequiredService<IOptions<EmailOptions>>())
                : new LogEmailSender(provider.GetRequiredService<ILogger<LogEmailSender>>()));
            services.AddScoped<FeedbackDeliveryService>();
            services.AddScoped<FeedbackAdminService>();
            services.AddScoped<FeedbackReplyEmailService>();
            services.AddSingleton<IFeedbackIssueTracker, GitHubIssueClient>();
            services.AddSingleton<IndexNowQueue>();
            services.AddSingleton<Mktba.Application.Services.Observability.ClientErrorService>();
            services.AddSingleton<ISearchEngineNotifier>(provider => provider.GetRequiredService<IndexNowQueue>());
            services.AddSingleton<IIndexNowClient, IndexNowClient>();
            // N-10 (#152): the two engines, or with SearchVisibility:UseFake (development, e2e) their demo fakes.
            services.AddSingleton<ISearchVisibilityProvider>(provider => UsesFakeSearchVisibility(provider)
                ? new FakeSearchVisibilityProvider(Domain.Entities.SearchEngine.Yandex)
                : ActivatorUtilities.CreateInstance<YandexWebmasterProvider>(provider));
            services.AddSingleton<ISearchVisibilityProvider>(provider => UsesFakeSearchVisibility(provider)
                ? new FakeSearchVisibilityProvider(Domain.Entities.SearchEngine.Google)
                : ActivatorUtilities.CreateInstance<GoogleSearchConsoleProvider>(provider));
            services.AddScoped<SearchVisibilityImportService>();
            services.AddScoped<SearchVisibilityService>();
            return services;
        }

        private static bool UsesFakeSearchVisibility(IServiceProvider provider)
            => provider.GetRequiredService<IOptions<SearchVisibilityOptions>>().Value.UseFake;
    }
}
