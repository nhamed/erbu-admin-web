using Erbu.Admin.Bff.Security;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace Erbu.Admin.Bff.Tests;

public sealed class ForbiddenDevelopmentAuthenticationConfigurationGuardTests
{
    [Theory]
    [InlineData("Auth:DevSecret")]
    [InlineData("Auth:DevSecretFile")]
    [InlineData("DevBypass:Enabled")]
    [InlineData("Auth:DevBypassAllowed")]
    [InlineData("Auth:DevBypassAllowedForLocalhost")]
    public void ThrowIfConfigured_RejectsForbiddenKeyEvenWhenEmpty(string key)
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                [key] = string.Empty,
            })
            .Build();

        var exception = Assert.Throws<InvalidOperationException>(
            () => ForbiddenDevelopmentAuthenticationConfigurationGuard.ThrowIfConfigured(configuration));

        Assert.Contains(key, exception.Message, StringComparison.Ordinal);
        Assert.Contains("empty values are also rejected", exception.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void ApplicationStartsNormallyWhenForbiddenKeysAreAbsent()
    {
        using var factory = new WebApplicationFactory<Program>();

        _ = factory.Server;
    }
}
