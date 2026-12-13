using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Xunit;

namespace LupiraMapsBff.IntegrationTests;

public class AllowlistTests(BffTestFactory factory) : IClassFixture<BffTestFactory>
{
    private const string DeviceKey = "DeviceKey 0123456789abcdef0123456789abcdef.0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    [Theory]
    [InlineData("/api/mcp")]
    [InlineData("/api/internal/items")]
    [InlineData("/api/sync/changes")]
    [InlineData("/contact-api/address-books")]
    [InlineData("/location-api/devices")]
    [InlineData("/photo-api/photos")]
    [InlineData("/photo-api/openapi/v1.json")]
    public async Task Unlisted_path_under_a_proxied_prefix_is_404(string path)
    {
        var client = Client();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", BffTestFactory.MintToken());

        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(path)).StatusCode);
    }

    // A templated sibling (`/places/{id}`, `/items/{id}`) must not swallow an unlisted literal segment.
    [Theory]
    [InlineData("/geo-api/places/duplicates", "/places/duplicates")]
    [InlineData("/api/items/thin", "/items/thin")]
    public async Task Unlisted_sibling_of_a_templated_route_is_404_and_never_forwarded(string path, string upstreamPath)
    {
        var client = Client();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", BffTestFactory.MintToken());

        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(path)).StatusCode);
        Assert.DoesNotContain(factory.Upstream.ReceivedPaths, p => p == upstreamPath || p == path);
    }

    [Fact]
    public async Task Place_from_pin_is_forwarded()
    {
        var client = Client();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", BffTestFactory.MintToken());

        var resp = await client.PostAsJsonAsync("/geo-api/places/from-pin", new { latitude = 60.13, longitude = 12.99 });
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("/places/from-pin", (await resp.Content.ReadFromJsonAsync<UpstreamEcho>())!.Path);
    }

    [Theory]
    [InlineData("/geo-api/places/from-geocode", "/places/from-geocode")]
    [InlineData("/geo-api/places", "/places")]
    public async Task Unlisted_place_creation_is_404_and_never_forwarded(string path, string upstreamPath)
    {
        var client = Client();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", BffTestFactory.MintToken());

        var resp = await client.PostAsJsonAsync(path, new { osmType = "way", osmId = 42 });
        Assert.Equal(HttpStatusCode.NotFound, resp.StatusCode);
        Assert.DoesNotContain(factory.Upstream.ReceivedPaths, p => p == upstreamPath);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("Bearer abc")]
    [InlineData("DeviceKey not-a-key")]
    public async Task Device_ingest_rejects_a_missing_or_malformed_key(string? authorization)
    {
        var resp = await Client(authorization).GetAsync("/ingest/location/state");

        Assert.Equal(HttpStatusCode.Unauthorized, resp.StatusCode);
    }

    [Fact]
    public async Task Device_ingest_forwards_a_well_formed_key_untouched_at_the_upstream_path()
    {
        var resp = await Client(DeviceKey).GetAsync("/ingest/location/state");
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);

        var echo = (await resp.Content.ReadFromJsonAsync<UpstreamEcho>())!;
        Assert.Equal("/ingest/location/state", echo.Path);
        Assert.Equal(DeviceKey, echo.Authorization);
    }

    [Fact]
    public async Task Depz_without_the_probe_key_is_401()
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await Client().GetAsync("/depz")).StatusCode);
    }

    private HttpClient Client(string? authorization = null)
    {
        var client = factory.CreateClient(new() { AllowAutoRedirect = false });
        if (authorization is not null)
            client.DefaultRequestHeaders.TryAddWithoutValidation("Authorization", authorization);
        return client;
    }
}
