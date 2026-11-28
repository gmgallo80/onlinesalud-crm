const base = "http://localhost:3000";

async function main() {
  const health = await fetch(`${base}/api/health`).then((r) => r.json());
  console.log("HEALTH", health);

  const trackRes = await fetch(`${base}/api/tracking`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      eventType: "page_view",
      landingUrl:
        "http://localhost:3000/?utm_source=google&utm_medium=cpc&utm_campaign=test",
      utmSource: "google",
      utmMedium: "cpc",
      utmCampaign: "test",
      gclid: "gclid_e2e_2",
    }),
  });
  const trackCookies = trackRes.headers.getSetCookie?.() ?? [];
  const trackJson = await trackRes.json();
  console.log("TRACK", trackJson);

  const cookieHeader = trackCookies.map((c) => c.split(";")[0]).join("; ");

  const leadRes = await fetch(`${base}/api/leads/public`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    },
    body: JSON.stringify({
      firstName: "María",
      lastName: "Prueba",
      phone: "5491100112233",
      email: "maria@example.com",
      ages: [38, 36, 4],
      incomeType: "MONOTRIBUTO",
      zone: "Caballito",
      provider: "swiss-medical",
      timeline: "ASAP",
      consent: true,
      utmSource: "google",
      utmMedium: "cpc",
      utmCampaign: "test",
      utmContent: "ad01",
      utmTerm: "cotizar prepaga",
      gclid: "gclid_e2e_2",
      landingUrl: "http://localhost:3000/?utm_campaign=test",
      visitorId: trackJson.visitorId,
      sessionId: trackJson.sessionId,
    }),
  });
  const leadJson = await leadRes.json();
  console.log("LEAD", leadJson);

  const login = await fetch(`${base}/login`);
  console.log("LOGIN_HTTP", login.status);

  const admin = await fetch(`${base}/admin`, { redirect: "manual" });
  console.log("ADMIN_UNAUTH", admin.status, admin.headers.get("location"));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
