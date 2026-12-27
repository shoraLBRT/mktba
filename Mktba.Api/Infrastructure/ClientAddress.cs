using System.Net;
using System.Net.Sockets;

namespace Mktba.Api.Infrastructure;

/// <summary>The visitor's address as the per-client rate limits count it.</summary>
public static class ClientAddress
{
    /// <summary>
    /// Whom an address stands for: an IPv4 address (also written as IPv6), or the /64 network of an IPv6
    /// one. A single subscriber gets at least a /64, so limits per full address could be walked around.
    /// </summary>
    public static string Key(IPAddress? address)
    {
        if (address is null)
        {
            return "ip:unknown";
        }

        if (address.IsIPv4MappedToIPv6)
        {
            address = address.MapToIPv4();
        }

        return address.AddressFamily == AddressFamily.InterNetworkV6
            ? "ip:" + Convert.ToHexString(address.GetAddressBytes().AsSpan(0, 8)) + "/64"
            : "ip:" + address;
    }
}
