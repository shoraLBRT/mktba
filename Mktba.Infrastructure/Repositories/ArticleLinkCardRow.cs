namespace Mktba.Infrastructure.Repositories
{
    /// <summary>An article one page leads to (O-11, #155): «упоминается в» or a suggested related article.</summary>
    public sealed record ArticleLinkCardRow(int Id, string Title, string Slug);
}
