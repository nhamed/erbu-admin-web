using Erbu.Admin.Bff.Auth;
using Erbu.Admin.Bff.Hubs;
using Erbu.Admin.Bff.Middleware;
using Erbu.Admin.Bff.Transforms;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;
using Yarp.ReverseProxy.Transforms.Builder;

var builder = WebApplication.CreateBuilder(args);

// DEV-SEC-SECRETS-HYGIENE-AUDIT-1118-001 — a development bypass secret is refused at startup, whatever the environment: the bypass
// is removed, a leftover key must fail loudly instead of being silently ignored.
if (!string.IsNullOrEmpty(builder.Configuration["Auth:DevSecret"]))
    throw new InvalidOperationException(
        "Auth:DevSecret est configuré : le contournement d'authentification de développement est supprimé — retirez cette clé (connexion réelle obligatoire).");

// ---- Auth: OIDC JWT from EdgeGateway / AuthIdentityService ----
var authSection = builder.Configuration.GetSection("Auth");
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(o =>
    {
        o.Authority = authSection["Authority"];
        o.Audience = authSection["Audience"] ?? "Erbu.Clients";
        o.RequireHttpsMetadata = !builder.Environment.IsDevelopment();
        o.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
        };

        o.Events = new JwtBearerEvents
        {
            OnMessageReceived = ctx =>
            {
                var accessToken = ctx.Request.Query["access_token"];
                var path = ctx.HttpContext.Request.Path;
                if (!string.IsNullOrEmpty(accessToken) && path.StartsWithSegments("/hubs"))
                {
                    ctx.Token = accessToken;
                }
                return Task.CompletedTask;
            }
        };
    });

// DEV-SEC-SECRETS-HYGIENE-AUDIT-1118-001 / owner's decision « au strict » (15/09) — no environment opens the admin surface:
// in Development the policies accepted anyone and a proxy transform signed an admin identity on every relayed request
// (with a secret committed in appsettings.Development.json and as a code default). An operator signs in for real; YARP
// forwards their own Authorization header.
builder.Services.AddAuthorization(o =>
{
    o.AddPolicy("RequireAdmin", p => p.RequireClaim("role", "Admin", "Operator"));
});

// ---- Admin key provider (server-side only, never exposed to browser) ----
builder.Services.AddSingleton<AdminKeyProvider>();

// ---- YARP reverse proxy transforms ----
builder.Services.AddSingleton<ITransformProvider, AdminKeyTransformProvider>();
builder.Services
    .AddReverseProxy()
    .LoadFromConfig(builder.Configuration.GetSection("ReverseProxy"));

// ---- SignalR for hub proxying ----
builder.Services.AddSignalR();

// ---- CORS (dev only: Angular on :4200/:4201, BFF on :5200) ----
builder.Services.AddCors(o =>
{
    o.AddPolicy("DevCors", p => p
        .WithOrigins("http://localhost:4200", "http://localhost:4201")
        .AllowAnyHeader()
        .AllowAnyMethod()
        .AllowCredentials());
});

var app = builder.Build();

// DEV-SEC-SECRETS-HYGIENE-AUDIT-1118-001 — Secrets:GeoSearchAdminKey is no longer in Git (user-secrets in development,
// Secrets__GeoSearchAdminKey elsewhere): its absence stops the start here, not at the first admin search.
_ = app.Services.GetRequiredService<AdminKeyProvider>();

// ---- Middleware pipeline ----
app.UseCorrelationId();

if (app.Environment.IsDevelopment())
{
    app.UseCors("DevCors");
}

app.UseDefaultFiles();
app.UseStaticFiles();

app.UseRouting();

app.UseAuthentication();
app.UseAuthorization();

// ---- SignalR proxy hubs ----
app.MapHub<AdminNotificationsHub>("/hubs/secure").RequireAuthorization();
app.MapHub<AdminVoipHub>("/hubs/voip").RequireAuthorization();
app.MapHub<AdminOrchestratorHub>("/hubs/orchestrator").RequireAuthorization();
app.MapHub<AdminTripPlannerHub>("/hubs/trip-planner").RequireAuthorization();
app.MapHub<AdminIngestionHub>("/hubs/ingestion").RequireAuthorization("RequireAdmin");
app.MapHub<AdminSearchOpsHub>("/hubs/search-ops").RequireAuthorization("RequireAdmin");

// ---- YARP proxy for REST APIs ----
app.MapReverseProxy();

// ---- SPA fallback: cockpit sub-app then main app ----
app.MapFallbackToFile("/cockpit/{**slug}", "cockpit/index.html");
app.MapFallbackToFile("index.html");

app.Run();
