# Google Play checklist

Checked on 7 December 2026 against Google's pages on [user content](https://support.google.com/googleplay/android-developer/answer/9876937),
[account deletion](https://support.google.com/googleplay/android-developer/answer/13327111),
[developer accounts](https://support.google.com/googleplay/android-developer/answer/13628312),
[the Android version to build for](https://support.google.com/googleplay/android-developer/answer/11926878) and
[store pictures](https://support.google.com/googleplay/android-developer/answer/9866151).

Read `docs/app-store-checklist.md` first. Most of it is the same for both stores. This page lists only what Google adds.

**In short:** the same accounts, website and legal text serve both stores. Google adds one web page and terms of use. The larger gap is that **the app has
never been run on an Android phone**, so the iPhone version should go first.

## 1. What the owner decides or arranges

| | What | Why | Notes |
|---|---|---|---|
| 1 | **A Google Play account in the company's name** | Without it there is no release. | It needs the same D-U-N-S number as Apple. Choose "organization", not "personal": a new personal account must first run a test with 12 people for 14 days. |
| 2 | **Terms of use, checked by a lawyer** | People must accept rules on what they may post before they write a review or add photos. | Today sign-up asks only for the privacy policy. A draft is in `docs/terms-of-use-draft.md`, for the lawyer who checks the policy. |
| 3 | **A "delete my account" page on the website** | Google wants a way to ask for deletion without installing the app again. | A third page beside support and the privacy policy. An email or WhatsApp message to the contact address is enough, if someone answers it. |
| 4 | **A Firebase project** (free) | Android phones get notifications only through Google's own service. | The owner creates it with the company's Google account. Its key goes only into Expo's settings, never into the project or the chat. |
| 5 | **An Android phone to try it on** | See above. | Any recent one. |

## 2. What is ready

| Google asks for | In Bookly |
|---|---|
| Built for Android 16 (API level 36) or later | Yes, from the tools the app is built with. |
| Deleting the account inside the app | Yes. For business owners it needs the 0065 and 0066 live step. |
| Reporting content, and acting on it | Built, for reviews and for businesses. It needs the 0067 and 0068 live steps. |
| Blocking people | The admins can stop someone from reviewing and can suspend a business. Customers cannot message each other, so nobody needs a block list of their own. |
| Location only while the app is open | Yes: for a home visit, and when an owner sets their business's location. Never in the background. |
| Choosing a photo without access to all photos | Yes, through the phone's own picker. |

## 3. What Claude does next

- [ ] Once the lawyer has approved the terms of use, put them in the app and ask for them at sign-up together with the privacy policy.
- [ ] Write the website's pages, once the owner has chosen its address.
- [ ] Set the permanent identifier (`android.package`) once the owner has chosen it; a build needs it. The first test build used a temporary one.
- [x] Leave out the permissions the app does not use (drawing over other apps, the phone's storage), and keep the sign-in out of phone backups.
- [x] Run the app on an Android emulator (Android 16, 10 December 2026): the main screens, the back button, the keyboard. Three fixes came from it.
- [ ] On a real Android phone: notifications, maps and call links, large text, and the keyboard on an older Android (14 or earlier).
- [ ] Take the store pictures from an Android phone or emulator.

## 4. Answers for Google's "Data safety" form

Everything is collected to make the app work, sent encrypted, and deleted with the account, except what the privacy policy says is kept. Nothing is used for
advertising.

| Google's type | What it is in Bookly | Required or optional |
|---|---|---|
| Name | Account, bookings | Required for booking |
| Phone number | Sign-in, bookings | Required for booking |
| Address | Home visits | Optional |
| Precise location, approximate location | Home visits, saved with the booking. An owner's phone, if they use it to set the business's location | Optional |
| User IDs | The account | Required for booking |
| Photos | Pets, businesses, team members | Optional |
| Other user-generated content | Reviews, booking notes, owners' notes about customers | Optional |
| Purchase history | Bookings and packages | Required for booking |
| Other info | Gender; a pet's details and its vaccine and treatment record | Gender is required for booking, pets are optional |
| Device or other IDs | The code for notifications | Optional |

- **Shared with others:** a business sees the bookings made with it. Google does not count this when the person starts it themselves and expects it. Confirm
  this with the lawyer, together with the companies that only process data for us (hosting, text messages).
- **Other declarations:** no ads. Not aimed at children. The content rating form asks about user content: say yes.
- **Test sign-in for the reviewer:** the same test number as for Apple. It goes only into the Play Console.

## 5. Store listing

The name and the long description are those in the App Store checklist. Google adds:

| | Arabic | English |
|---|---|---|
| Short description (80 characters at most) | احجز موعدك لدى الحلاق والصالون والسبا والبيطري والقاعات في القصيم | Book barbers, salons, spas, vets and event halls in Qassim |

| Picture | Size |
|---|---|
| Icon | 512 × 512, PNG |
| Feature graphic | 1024 × 500, JPEG or PNG without transparency |
| Phone pictures | 2 to 8. At least four of 1080 × 1920 or larger (9:16) to be recommended by the store |
