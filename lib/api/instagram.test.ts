import { instagramLoginUrl } from "./instagram";

test("launches the Instagram-compatible Unified Login configuration with Meta's generated URL parameters", () => {
    const previousId = process.env.INSTAGRAM_APP_ID;
    const previousConfig = process.env.INSTAGRAM_CONFIG_ID;
    try {
        process.env.INSTAGRAM_APP_ID = "123456789";
        process.env.INSTAGRAM_CONFIG_ID = "987654321";
        const redirect = "https://preview.imenuapp.com.br/api/instagram/callback";
        const url = new URL(instagramLoginUrl(redirect, "signed-state"));
        expect(url.origin + url.pathname).toBe("https://www.facebook.com/dialog/oauth");
        expect(Object.fromEntries(url.searchParams)).toEqual({
            client_id: "123456789", config_id: "987654321", redirect_uri: redirect,
            response_type: "code", display: "popup", override_default_response_type: "true",
            prompt: "login", state: "signed-state",
        });
    } finally {
        if (previousId === undefined) delete process.env.INSTAGRAM_APP_ID;
        else process.env.INSTAGRAM_APP_ID = previousId;
        if (previousConfig === undefined) delete process.env.INSTAGRAM_CONFIG_ID;
        else process.env.INSTAGRAM_CONFIG_ID = previousConfig;
    }
});
