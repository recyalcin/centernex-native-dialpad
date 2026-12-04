# Centernex browser dialpad — reference POC

This is a sanitized, single-user development reference derived from the existing Asterisk/JsSIP implementation. No customer credentials are included. The original configuration used UDP registration and unencrypted local WebSocket signaling. The packaged Compose file binds published ports to loopback to avoid inadvertent public exposure; this change may prevent inbound SIP/RTP from reaching the gateway on some networks. Do not expose ports broadly to fix this. Have the network engineer configure provider-restricted SIP/RTP access, NAT and advertised addresses as required for the approved staging topology. This is not a production installation or a supported SIP trunk.

## Run locally
1. Install Docker Engine/Desktop and Compose, use Chrome/Edge, and obtain a provisioned SIP user and the approved registrar from Centernex. Confirm software gateway eligibility.
2. Copy `.env.example` to `.env`, replace domain/user/password, choose a strong unique BROWSER_SIP_PASSWORD. Do not expose `.env` or upstream credentials to browsers. The transport variable is informational; changing it alone does not reconfigure PJSIP.
3. `docker compose up --build`
4. Visit `http://127.0.0.1:8001` and enter `ws://127.0.0.1:8088/ws`, `asterisk.local`, the local SIP user and its password. Click Connect. Allow microphone access.
5. `docker compose exec asterisk asterisk -rx "pjsip show registrations"` should show Registered for the upstream account; browser registration is a separate check.
6. Call 600 for local microphone echo. Use an approved test destination for outbound calls. Trigger the provider's deskphone Test Ring for inbound calls. Test both audio directions, caller ID, answer, hangup, mute, hold and DTMF. Verify provider-side call logs separately.
7. Debug with `docker compose logs -f asterisk` and `docker compose exec asterisk asterisk -rx "pjsip show contacts"`. Check NAT, Request-URI and codec negotiation. Stop with `docker compose down`.

## Production gates
HTTPS/WSS, trusted certificates, version-pinned maintained dependencies (including self-hosted JsSIP), authenticated per-user SIP accounts, approved dial destinations and spend limits, provider-restricted network access, ICE/STUN/TURN and NAT testing, credential rotation, audit logs, and per-tenant routing are required. The browser has an empty explicit ICE server list; Asterisk has a sample STUN setting. Replace with approved infrastructure. Never publish this Compose deployment as-is. The example does not implement call records, AI transcription, recording or CRM identity mapping. These must be validated/integrated separately. Do not test with real customer data until approved. No live test was performed on this sanitized build.
