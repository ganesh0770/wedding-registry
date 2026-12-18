# Mobile registry enhancements (additive update)

This update is based on the original Wedding Registry project. Existing routes and major features were retained; the changes below add the requested responsive and registry workflows.

## Included

- Mobile-first left navigation drawer; the brand mark/name is hidden on narrow screens. The drawer closes on route changes, Escape, backdrop click, resize to desktop, and logout.
- Desktop horizontal navigation remains in place. The Live Demo link is only shown to signed-out visitors.
- Dashboard registry rows expand on selection to reveal Manage, Gifts, QR Invite, and Guest View actions.
- Planning workspace rows expand on selection; the existing task, budget, vendor, planner assistant and member features remain inside the selected workspace.
- Chat retains its existing WebRTC voice/video calls, persisted call history, media/file attachments, voice notes and payment requests. Additions include camera capture, current-location link sharing, contact cards, call-history filtering, and phone-number invitations through WhatsApp/SMS with a native phone-call link.
- A Claimed Gifts page accepts a registry QR scan or pasted registry URL. It opens the existing public registry, which lists all/available/claimed gifts; signed-in users also see their own claim history.
- Public registry gift images and profile avatars use dedicated public-object upload endpoints rather than private chat media URLs.
- Registry creation supports Wedding, Reception, Birthday, Engagement, Anniversary, Baby Shower, Housewarming, Graduation and a custom Other event name.
- Profile adds avatar upload and a country-code phone field. Existing password reset/change and sign-out-all-devices actions remain available from Security.

## Required setup

1. Apply the new database migration from the backend environment:

   ```bash
   cd backend
   alembic upgrade head
   ```

2. Configure `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_REGION` and `R2_PUBLIC_URL` in the backend environment. The bucket must be publicly readable for registry gift and profile image URLs.
3. Configure bucket CORS to permit `PUT`, `GET` and `HEAD` from the deployed frontend origin and allow the `Content-Type` header. Do not expose storage credentials in frontend variables.
4. For production, test upload and public read access with the actual bucket and domain before enabling the UI for all users.

## Integration boundaries

- Phone-number contact discovery and verification are not enabled. The phone field is stored as profile contact data; an invitation opens the user's WhatsApp or SMS app. The app does not scrape or enumerate a device address book.
- EverGift voice/video calls between registered participants use the existing WebRTC flow and are recorded in the in-app call history. A `tel:` call is handed to the device's phone application; browsers do not expose carrier call status or device call logs to this website. Carrier call logging would require a telephony provider and explicit consent.
- Camera QR scanning requires HTTPS, camera permission, and browser support for `BarcodeDetector`; paste-the-URL remains the fallback.
- Live location is shared as a Google Maps link after the sender grants browser location permission. It is a one-time location share, not background tracking.

## Validation notes

- Python source files are syntax-checked with `compileall`.
- A full Next.js production build still needs to be run in an environment where the frontend dependencies can be installed. Network access to the npm registry was unavailable in the editing environment, so no successful production build is claimed.
