# Taha Wedding Invitation Sender

A separate invitation sender that embeds a personalized ribbon inside the first three seconds of a wedding video.

## Setup
The master video must be supplied as `assets/master.mp4` (the original TAHA-4K.mp4). It is not included in this initial GitHub upload. The complete downloadable project ZIP includes the original asset. Use Git (not GitHub's browser uploader, which limits individual files to 25 MiB) to add it.

Run `npm run check` and `npm test`. Requires Node 22, FFmpeg and Liberation Serif fonts; the Dockerfile installs runtime dependencies. Set `ADMIN_PASSWORD` to a strong password of at least 12 characters and run `npm start`, or deploy the Dockerfile to Railway with that environment variable. Use HTTPS and a single replica. Do not commit any API credentials.

The output is a 1080 × 1920 H.264/AAC MP4 with the guest ribbon visible from 0 to 3 seconds. The remaining video content and duration are preserved, with re-encoding. Output size is checked against 16 MB.

## Optional automatic WhatsApp sending
Set server-only `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_GRAPH_VERSION`, `WHATSAPP_TEMPLATE_NAME`, and `WHATSAPP_TEMPLATE_LANGUAGE`. Use an approved video-header template with static body text and recipient consent. Without these settings the app generates and downloads videos; supported browsers can open the file share sheet. API acceptance is not delivery confirmation. The in-memory duplicate guard is not durable across restarts. No live delivery or Railway deployment has been tested.

This repository is public at the owner's request. Any media committed to it is also public, independently of website authentication.
