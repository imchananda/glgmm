# GMMTV Series Tracker

Public timeline and calendar for GMMTV series, with an administrator interface backed by Google Sheets.

## Deploy on Vercel

Import this repository into Vercel. The repository root is the project root. Vercel serves the files in public and runs the /api/tracker function on Node.js 22.

Set these server-side environment variables for the deployment:

| Variable | Value |
| --- | --- |
| SHEETS_ID | ID of the existing Google spreadsheet |
| GOOGLE_CLIENT_EMAIL | Email of the Google service account with edit access to the spreadsheet |
| GOOGLE_PRIVATE_KEY | Private key for that service account, stored as a sensitive variable |
| TRACKER_ADMIN_PASSWORD | Random password of at least 24 characters, stored as a sensitive variable |

Open the public timeline at the deployment URL. To edit records, choose หลังบ้าน and sign in with the administrator password. The session expires after eight hours. The site will report missing configuration until the Google Sheets settings are present.