using System.Net;
using FluentAssertions;
using Mktba.Api.Infrastructure;

namespace Mktba.Api.Tests;

/// <summary>Whom a per-client limit counts together: a subscriber's whole IPv6 network, but each IPv4 address.</summary>
public sealed class ClientAddressTests
{
    [Theory]
    [InlineData("2001:db8:1:2::1", "2001:db8:1:2:ffff::9", true)]
    [InlineData("2001:db8:1:2::1", "2001:db8:1:3::1", false)]
    [InlineData("203.0.113.7", "::ffff:203.0.113.7", true)]
    [InlineData("203.0.113.7", "203.0.113.8", false)]
    public void GivenTwoAddresses_WhenKeyed_ThenOnlyOneClientsAddressesShareAKey(string first, string second, bool same)
    {
        var equal = ClientAddress.Key(IPAddress.Parse(first)) == ClientAddress.Key(IPAddress.Parse(second));

        equal.Should().Be(same);
    }
}
