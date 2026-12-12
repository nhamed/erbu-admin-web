using Erbu.Admin.Bff.Security;
using Microsoft.AspNetCore.Hosting;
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

    // Secrets:GeoSearchAdminKey is no longer in Git (DEV-SEC-SECRETS-HYGIENE-AUDIT-1118-001): like every host, the test host gets it
    // from outside the repository, here through its own settings.
    private const string ExternalGeoSearchAdminKey = "test-host-geo-search-admin-key";

    [Fact]
    public void ApplicationStartsNormallyWhenForbiddenKeysAreAbsent()
    {
        using var factory = new WebApplicationFactory<Program>()
            .WithWebHostBuilder(host => host.UseSetting("Secrets:GeoSearchAdminKey", ExternalGeoSearchAdminKey));

        _ = factory.Server;
    }

    [Fact]
    public void ApplicationRefusesToStartWithoutTheGeoSearchAdminKey_WhichNoCommittedSettingsFileCarries()
    {
        // « Testing » : neither appsettings.Development.json nor the user-secrets of the machine are read, only what Git carries.
        using var factory = new WebApplicationFactory<Program>()
            .WithWebHostBuilder(host => host.UseEnvironment("Testing"));

        var exception = Assert.Throws<InvalidOperationException>(() => factory.Server);

        Assert.Equal("Secrets:GeoSearchAdminKey is required", exception.Message);
    }
}
