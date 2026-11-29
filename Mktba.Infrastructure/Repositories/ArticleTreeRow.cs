namespace Mktba.Infrastructure.Repositories
{
    /// <summary>One article outside the trash as a node of the hierarchy, for planning a bulk move to the trash (A-02, #198).</summary>
    public sealed record ArticleTreeRow(int Id, int? ParentArticleId, string Title, int Order);
}
