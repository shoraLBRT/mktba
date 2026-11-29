using FluentAssertions;
using Mktba.Application.Exceptions;
using Mktba.Application.Services;

namespace Mktba.Application.Tests;

/// <summary>
/// S-14 (#16): a plain (single-opinion) paragraph is common to all schools and carries no school links.
/// The content saves that apply the rule are covered in <c>Mktba.Api.Tests.PlainParagraphSchoolsTests</c>.
/// </summary>
public class PlainParagraphSchoolsTests
{
    [Fact]
    public void GivenSingleOpinionWithSchools_WhenChecking_ThenReturnsPlainSchoolsError()
    {
        var error = ParagraphRules.CheckPlainParagraphSchools([new List<int> { 1 }]);

        error!.Code.Should().Be(AppErrors.ParagraphPlainSchoolsNotAllowed.Code);
    }

    [Fact]
    public void GivenSingleOpinionWithoutSchools_WhenChecking_ThenPasses()
    {
        ParagraphRules.CheckPlainParagraphSchools([new List<int>()]).Should().BeNull();
    }

    [Fact]
    public void GivenSeveralOpinionsWithSchools_WhenChecking_ThenPasses()
    {
        ParagraphRules.CheckPlainParagraphSchools([new List<int> { 1 }, new List<int> { 2 }]).Should().BeNull();
    }
}
