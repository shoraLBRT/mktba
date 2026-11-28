namespace Mktba.Domain.Entities;

/// <summary>
/// A user follows the comments under an article (C-05, #131): every comment published there after it
/// is a notification of theirs (<see cref="NotificationType.ArticleCommented"/>). It goes with the
/// article or the user.
/// </summary>
public class ArticleCommentSubscription
{
    public int ArticleId { get; set; }

    public Article Article { get; set; } = null!;

    public int UserId { get; set; }

    public User User { get; set; } = null!;

    public DateTime CreatedAt { get; set; }
}
