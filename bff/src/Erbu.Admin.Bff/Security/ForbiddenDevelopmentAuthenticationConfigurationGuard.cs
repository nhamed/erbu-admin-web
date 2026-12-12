namespace Erbu.Admin.Bff.Security;

public static class ForbiddenDevelopmentAuthenticationConfigurationGuard
{
    private static readonly string[] ForbiddenExactKeys =
    [
        "Auth:DevSecret",
        "Auth:DevSecretFile",
    ];

    private static readonly string[] ForbiddenKeyPrefixes =
    [
        "DevBypass:",
        "Auth:DevBypassAllowed",
    ];

    public static void ThrowIfConfigured(IConfiguration configuration)
    {
        ArgumentNullException.ThrowIfNull(configuration);

        var forbiddenKey = configuration
            .AsEnumerable()
            .Select(entry => entry.Key)
            .FirstOrDefault(IsForbiddenKey);

        if (forbiddenKey is not null)
        {
            throw new InvalidOperationException(
                $"Forbidden development authentication bypass configuration key '{forbiddenKey}' is present. " +
                "Remove it; empty values are also rejected.");
        }
    }

    private static bool IsForbiddenKey(string key) =>
        ForbiddenExactKeys.Contains(key, StringComparer.OrdinalIgnoreCase) ||
        ForbiddenKeyPrefixes.Any(prefix => key.StartsWith(prefix, StringComparison.OrdinalIgnoreCase));
}
