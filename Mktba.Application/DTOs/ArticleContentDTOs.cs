namespace Mktba.Application.DTOs
{
    public record ArticleInfoboxFieldCreateDto(
        int Order,
        string Key,
        string Label,
        string Value
    );

    public record ArticleInfoboxCreateDto(
        string? Title,
        string? Subtitle,
        List<ArticleInfoboxFieldCreateDto> Fields
    );

    public record ArticleInfoboxFieldDto(
        int Id,
        int Order,
        string Key,
        string Label,
        string Value
    );

    public record ArticleInfoboxDto(
        string? Title,
        string? Subtitle,
        List<ArticleInfoboxFieldDto> Fields
    );

    public record ArticleRelatedLinkCreateDto(
        int RelatedArticleId,
        int Order
    );

    /// <param name="RelatedArticleSlug">Current slug of the related article; ignored on update.</param>
    public record ArticleRelatedLinkDto(
        int Id,
        int RelatedArticleId,
        string RelatedArticleTitle,
        int Order,
        string RelatedArticleSlug = ""
    );

    /// <summary>
    /// SEO overrides of an article as the editor set them. Blank strings are stored as null; null
    /// means "use the fallback" (see <see cref="ArticleMetaDto"/>).
    /// </summary>
    /// <param name="Title">Title for search engines and link previews, at most 70 characters (article_seo_title_too_long).</param>
    /// <param name="Description">Description for search engines and link previews, at most 160 characters (article_seo_description_too_long).</param>
    /// <param name="SocialImageUrl">
    /// Image for link previews (og:image): an absolute http or https URL, or a site-relative path
    /// starting with a single "/"; at most 2048 characters. Anything else fails with article_social_image_url_invalid.
    /// </param>
    /// <param name="NoIndex">True asks search engines not to index the article.</param>
    public record ArticleSeoDto(
        string? Title,
        string? Description,
        string? SocialImageUrl,
        bool NoIndex
    );

    /// <summary>
    /// Read only: the page metadata a reader's page uses, with the fallbacks applied.
    /// </summary>
    /// <param name="Title">The SEO title, else the article title.</param>
    /// <param name="Description">
    /// The SEO description, else the summary, else the plain text of the first paragraph's default
    /// opinion cut to 160 characters; null when the article has none of them.
    /// </param>
    /// <param name="SocialImageUrl">The social image URL as stored, or null.</param>
    /// <param name="NoIndex">
    /// True when the page must carry robots noindex: the article is marked noindex, is not Published
    /// (an editor viewing a draft), or is a stub with no content yet (O-07).
    /// </param>
    public record ArticleMetaDto(
        string Title,
        string? Description,
        string? SocialImageUrl,
        bool NoIndex
    );

    /// <param name="Tags">
    /// Tag names of the article's language, in order (M-06, #70): trimmed, white space collapsed,
    /// blanks dropped, a repeat in another case kept once; at most 16, each at most 50 characters and
    /// without a comma. A name no tag has yet creates the tag.
    /// </param>
    /// <param name="Slug">Optional URL segment; null or blank generates one from the title.</param>
    /// <param name="Seo">Optional SEO overrides; null means none.</param>
    /// <param name="EditComment">Optional note stored on the first revision (at most 500 characters).</param>
    /// <param name="Locale">
    /// Language of the new article: a supported code such as "ru" or "en"; null or blank means "ru".
    /// Fixed once the article exists. An unsupported code fails with locale_unsupported.
    /// </param>
    /// <param name="TranslationOfId">
    /// Optional (I-06, #110): the article this one translates. The new article joins its translation
    /// group, in <c>locale</c>, with its own slug and status (Draft), and matches the source's latest
    /// revision. Fails with article_translation_source_not_found when the caller cannot see that
    /// article and article_translation_exists when the group already has a version in the language.
    /// </param>
    public record ArticleContentCreateDto(
        string Title,
        int? ParentArticleId,
        List<ParagraphCreateDto> Paragraphs,
        ArticleInfoboxCreateDto? Infobox,
        string? Summary,
        List<string>? Tags,
        List<ArticleRelatedLinkCreateDto>? RelatedLinks,
        string? Slug = null,
        string? EditComment = null,
        string? Locale = null,
        ArticleSeoDto? Seo = null,
        int? TranslationOfId = null
    );

    /// <param name="Tags">
    /// Tag names, in order. On update a full replace, with the rules of <see cref="ArticleContentCreateDto"/>;
    /// a tag's name follows renames and merges, so a read may differ from what was saved.
    /// </param>
    /// <param name="Slug">
    /// The article's URL segment. Always set on read. On update, null or blank keeps the current
    /// slug; a new value is validated, and the old slug keeps working as a redirect.
    /// </param>
    /// <param name="PublishedAt">Read only: when the article was first published (UTC), null if never. Ignored on update.</param>
    /// <param name="UpdatedAt">Read only: when the article was last saved (UTC). Ignored on update.</param>
    /// <param name="EditComment">Write only: optional note stored on the revision this update creates (at most 500 characters). Always null on read.</param>
    /// <param name="Locale">Read only: the article's language code ("ru", "en"); the slug is unique within it. Ignored on update.</param>
    /// <param name="TranslationGroupId">Read only: shared by an article and its translations. Ignored on update.</param>
    /// <param name="Seo">
    /// The SEO overrides. Always set on read. On update it replaces them like the other fields:
    /// null clears every override and the noindex flag.
    /// </param>
    /// <param name="Meta">Read only: effective page metadata with the fallbacks applied. Ignored on update.</param>
    /// <param name="Sources">
    /// Read only: the directory entries the opinions of the article cite (<c>opinions[].sources[].sourceId</c>),
    /// each once, in the order they are first cited. Always set on read. Ignored on update: citations
    /// are written on the opinions, entries through <c>/sources</c>.
    /// </param>
    /// <param name="Authors">
    /// Read only: who wrote the article, for the reader — the author first, then the co-authors in a
    /// stable order; only users with a display name, so the list may be empty. Set by the content
    /// reads (<c>GET</c> by id and by slug); null in the answer to a save. Ignored on update:
    /// authorship is changed through <c>/articles/{id}/authors</c>.
    /// </param>
    /// <param name="TagLinks">
    /// Read only: <c>tags</c> with the slug of each tag's page (<c>/tags/{slug}</c>), in the same
    /// order. Always set on read. Ignored on update: tags are written as <c>tags</c>.
    /// </param>
    /// <param name="Translations">
    /// Read only (I-06, #110): the other language versions of the text the caller may see, by
    /// locale — for a reader only Published ones. Set by the content reads; null in the answer to a
    /// save. Ignored on update.
    /// </param>
    /// <param name="TranslatedFrom">
    /// Read only: the article this one was translated from and whether it has changed since, for those
    /// who may edit the article; null for an original, for a reader, or when the source is gone.
    /// </param>
    /// <param name="TranslatedFromRevision">
    /// The source's revision number the translation matches; read for those who may edit it. On
    /// update null keeps it, a number records it (a translator brings the translation up to date): it
    /// must be a revision of the source (article_translation_revision_invalid). Ignored for an original.
    /// </param>
    /// <param name="Version">
    /// Read only (E-16, #146): the article's current version, +1 on every save of its content. The
    /// editor sends it back as <paramref name="ExpectedVersion"/>. Ignored on update.
    /// </param>
    /// <param name="ExpectedVersion">
    /// On update: the version the edits are based on (the <paramref name="Version"/> the editor
    /// loaded or got from its last save). A different current version — someone saved the article
    /// since — answers 409 article_version_conflict and changes nothing. Null skips the check; null
    /// on read.
    /// </param>
    /// <param name="MentionedIn">
    /// Read only (O-11, #155): «упоминается в» — the Published articles of the default locale whose
    /// text links to this one, by its current slug or an old one, by title, at most 20. Null when
    /// there are none, for an article outside the default locale and in the answer to a save. Ignored
    /// on update.
    /// </param>
    /// <param name="SuggestedLinks">
    /// Read only (O-11, #155): related articles picked automatically when <paramref name="RelatedLinks"/>
    /// has none — Published articles of the same locale with text, not this one nor its children:
    /// those sharing most tags first, then the article's siblings in the tree; at most 5. Null when
    /// the article has related links, or nothing fits. Ignored on update.
    /// </param>
    /// <param name="PendingEdit">
    /// Read only (A-04b, #253): set on the editor's read (<c>edit=true</c>) of a Published article with
    /// an edit waiting for review, whose content the read then gives instead of the published one.
    /// Null otherwise. Ignored on update.
    /// </param>
    /// <param name="EditCount">
    /// Read only (R-25, #373): how many times the article was edited after its creation, up to the
    /// revision readers are served — an edit waiting for review is not counted, also for those who
    /// may edit the article; for one that is not Published, up to the latest revision. Set by the
    /// content reads; null in the answer to a save. Ignored on update.
    /// </param>
    public record ArticleContentDto(
        int Id,
        string Title,
        List<ParagraphDto> Paragraphs,
        ArticleInfoboxDto? Infobox,
        string? Summary,
        List<string> Tags,
        List<ArticleRelatedLinkDto>? RelatedLinks,
        string? Slug = null,
        DateTime? PublishedAt = null,
        DateTime? UpdatedAt = null,
        string? EditComment = null,
        string? Locale = null,
        Guid? TranslationGroupId = null,
        ArticleSeoDto? Seo = null,
        ArticleMetaDto? Meta = null,
        List<SourceDto>? Sources = null,
        List<ArticleAuthorDto>? Authors = null,
        List<ArticleTagDto>? TagLinks = null,
        List<ArticleTranslationDto>? Translations = null,
        ArticleTranslationSourceDto? TranslatedFrom = null,
        int? TranslatedFromRevision = null,
        int? Version = null,
        int? ExpectedVersion = null,
        List<ArticleLinkCardDto>? MentionedIn = null,
        List<ArticleLinkCardDto>? SuggestedLinks = null,
        ArticlePendingEditDto? PendingEdit = null,
        int? EditCount = null
    );

    /// <summary>
    /// An edit of a Published article waiting for review (A-04b, #253), as the editor reads it: the
    /// content around it is the newest revision, while readers are served <paramref name="PublishedRevisionNumber"/>.
    /// </summary>
    /// <param name="RevisionNumber">The newest revision: what approval publishes.</param>
    /// <param name="PublishedRevisionNumber">The revision readers are served.</param>
    /// <param name="ReturnedAt">When a reviewer returned the edit; null while it waits for review.</param>
    /// <param name="ReturnedByDisplayName">Who returned it.</param>
    /// <param name="ReturnComment">The reviewer's comment on the return.</param>
    public record ArticlePendingEditDto(
        int RevisionNumber,
        int PublishedRevisionNumber,
        DateTime? ReturnedAt = null,
        string? ReturnedByDisplayName = null,
        string? ReturnComment = null);

    /// <summary>An article another one leads to (O-11, #155): its reader page is <c>/{Slug}</c> in its locale.</summary>
    public record ArticleLinkCardDto(int Id, string Title, string Slug);

    /// <summary>Another language version of an article (I-06, #110).</summary>
    /// <param name="Slug">Its slug, unique within <paramref name="Locale"/>: the page is that language's <c>/{slug}</c>.</param>
    /// <param name="NoIndex">
    /// The version asks search engines not to index it (M-10): the page's hreflang links (O-08, #104)
    /// leave it out, as the sitemap does.
    /// </param>
    public record ArticleTranslationDto(int ArticleId, string Locale, string Slug, string Title, Domain.Entities.ArticleStatus Status, bool NoIndex);

    /// <summary>The article a translation was made from, as its editors see it (I-06, #110).</summary>
    /// <param name="Revision">The source's revision the translation matches.</param>
    /// <param name="LatestRevision">The source's latest revision.</param>
    /// <param name="IsOutdated">True when the source was saved after <paramref name="Revision"/>: the translation needs a look.</param>
    public record ArticleTranslationSourceDto(
        int ArticleId, string Locale, string Slug, string Title, int Revision, int LatestRevision, bool IsOutdated);

    /// <summary>A tag of an article as readers see it (M-06, #70).</summary>
    /// <param name="Name">The tag's name.</param>
    /// <param name="Slug">The slug of the tag page, <c>/tags/{slug}</c>, unique within the article's language.</param>
    public record ArticleTagDto(string Name, string Slug);

    /// <summary>A person credited on an article as readers see them (P-06, #94): no id, no email.</summary>
    /// <param name="DisplayName">The name the user chose for their profile.</param>
    /// <param name="Slug">
    /// The profile slug when the author page <c>/authors/{slug}</c> answers now (the user is credited
    /// on at least one Published article); null otherwise — the author of a draft seen in a preview
    /// has no page to link to yet.
    /// </param>
    public record ArticleAuthorDto(string DisplayName, string? Slug);

    /// <summary>
    /// Result of looking an article up by slug: either its content (the slug is current) or the
    /// current slug to redirect to (the slug is an old one).
    /// </summary>
    public record ArticleSlugLookup(ArticleContentDto? Content, string? RedirectToSlug);
}
