# App Store checklist

Checked on 7 December 2026 against Apple's [review guidelines](https://developer.apple.com/app-store/review/guidelines/), its pages on
[account deletion](https://developer.apple.com/support/offering-account-deletion-in-your-app/) and
[app privacy](https://developer.apple.com/app-store/app-privacy-details/), and its
[upcoming requirements](https://developer.apple.com/news/upcoming-requirements/). For Google Play see `docs/google-play-checklist.md`.

**In short:** the app itself is close. Most of what is missing is accounts, legal text and real businesses, and only the owner can arrange those.

## 1. What the owner decides or arranges

In the order they hold things up:

| | What | Why | Notes |
|---|---|---|---|
| 1 | **The name in the store** | Each App Store name can be used once. | As far as we know, an app for tracking books you read is already called "Bookly", and so is a booking tool for websites. Search the App Store for "Bookly" first. A longer name may work: «Bookly: حجز مواعيد». Ask the lawyer about the trademark too. |
| 2 | **An Apple Developer account in the company's name** | Without it there are no test builds on real phones and no release. | Apple charges a yearly fee and asks for a D-U-N-S number, which is free and can take a while. The name must match the commercial registration. |
| 3 | **The privacy policy, checked by a lawyer** | Apple rejects placeholder text, and the app shows one today. | A full draft is in `docs/privacy-policy-draft.md`, with questions for the lawyer. The most important: customers' data is stored in India. |
| 4 | **A contact email and WhatsApp number** | Apple asks for a public contact in apps with reviews. | Business ones, not personal. The buttons in Profile are built and appear once the values are set. |
| 5 | **A small website** with a support page and the privacy policy | The store listing needs a link to each. | Two simple pages are enough for Apple. Google also wants a "delete my account" page. Claude can write them; the owner chooses the address. |
| 6 | **Text messages (Unifonic)** | Real customers cannot sign in without them. | `docs/sms-setup.md` |
| 7 | **Real businesses in the live app** | A reviewer who opens an empty app rejects it. | A few approved businesses with services, photos and free times. |
| 8 | **The app's permanent identifier** | It can never change after the first upload. | Today it would be `com.wziyas.mobile`. Better one that carries the company's web address. Customers hardly see it. |

## 2. What is ready

| Apple asks for | In Bookly |
|---|---|
| Browsing without an account (5.1.1) | Yes. Sign-in is asked for only when booking. |
| Deleting the account inside the app (5.1.1) | Yes. For business owners it needs the 0065 and 0066 live step. |
| A way to report reviews, filter words and block people (1.2) | Built. It needs the 0067 live step. |
| A way to report a business's page (1.2) | Built: a button at the end of every business page; the admins see the reported businesses and decide. It needs the 0068 live step, after 0067. |
| A clear reason for each permission (5.1.1) | Yes, in Arabic and English. Corrected on 7 December: photos are for pets too, and the visiting team uses the location to find the customer. |
| Location only for a feature that needs it (5.1.5) | Yes: for a home visit, and when an owner sets their business's location. Never in the background. |
| The privacy policy inside the app (5.1.1) | The link is in Profile and while signing up. The text is still the placeholder. |
| Paying outside Apple's system (3.1) | Allowed: these are services in the real world, and customers pay at the business. |
| "Sign in with Apple" (4.8) | Not needed: there is no Google or Facebook sign-in. |
| iPad | The app is for iPhone only, so no iPad pictures are needed. An iPad can still run it, and reviewers sometimes do. |
| Encryption question | Answered in the app's settings: only the standard kind (HTTPS). |

## 3. What Claude does next

- [ ] Put the final privacy text, the email and the WhatsApp number in the app, once the owner sends them.
- [ ] Set up the store build once the Apple account and the identifier exist.
- [ ] Take the store pictures from the demo, in Arabic and English. The size of the iPhone 18 Pro simulator (1206 × 2622) is one Apple accepts.
- [ ] Try a real build on a real iPhone, and open it once on an iPad.
- [ ] Make the reviewer's test account (section 5).

## 4. Answers for the App Store's privacy questions

All of it is linked to the person, used only to make the app work, and never used for tracking.

| Apple's category | What it is in Bookly |
|---|---|
| Name | Account, bookings |
| Phone number | Sign-in, bookings |
| Physical address | Home visits; a business's address |
| Precise location | Home visits, saved with the booking. An owner's phone, if they use it to set the business's location |
| Photos or videos | Pets, businesses, team members |
| Other user content | Reviews, booking notes, owners' notes about customers |
| User ID | The account |
| Device ID | The code for notifications |
| Purchase history | Bookings and packages |
| Other data types | Gender; a pet's details and its vaccine and treatment record |

- **Not collected:** payment details, contacts, browsing history, advertising data, usage statistics and crash reports.
- **To decide with the lawyer:** Apple's "Health" category is about people. A pet's record is listed under "Other data types" here. Declaring it under
  "Health" as well is the more careful choice.

**Age rating:** say yes to user-generated content (reviews with text). There is nothing violent, sexual or about gambling.

## 5. Notes for Apple's reviewer (draft)

Sign-in needs a Saudi mobile number, so the reviewer needs a test number with a fixed code. Supabase has a setting for this. **The number and the code go
only into App Store Connect, never into this file.** The test account needs one approved sample business, so that the reviewer sees both sides.

> Bookly is a booking app for services in Qassim, Saudi Arabia: barbers, spas, event services, pet clinics and event halls. It is in Arabic and English;
> change the language in Profile.
>
> You can browse without an account. To book, sign in with the test number and code given above. No text message is sent for this number.
>
> Customers pay at the business. There are no digital goods or in-app payments.
>
> Business mode: Profile, then the sample business. It shows the calendar, services, team and clients. New businesses are reviewed by us before
> customers can see them.
>
> Reviews: only a customer with a completed visit can write one. Offensive words are refused. Every review has a report button. We look at reports in
> the app's admin screens, and can hide a review, remove a reply, or block its author from writing more.
>
> Account deletion: Profile, then "Delete account". The owner of a business closes it first: business mode, More, "Close business permanently".
>
> Location is asked for only when a customer taps for it in a home visit, or an owner taps for it to set the business's location.

## 6. Store listing (draft)

| | Arabic | English |
|---|---|---|
| Name (30 characters at most) | Bookly: حجز مواعيد | Bookly: Book appointments |
| Subtitle (30 at most) | حلاق وسبا وقاعات وبيطري | Barbers, spas, halls and vets |
| Keywords (100 at most) | حجز,موعد,حلاق,صالون,سبا,مساج,مكياج,عروس,قاعة,استراحة,زواج,بيطري,قطط,القصيم,بريدة,عنيزة | salon,barber,spa,massage,makeup,bridal,wedding,hall,vet,pet,grooming,Qassim,Buraydah,Unaizah |

**Description, Arabic**

> احجز موعدك بلمسة واحدة، دون اتصال أو انتظار.
>
> • حلاقون وصالونات وسبا وخدمات مناسبات وعيادات بيطرية وقاعات واستراحات في القصيم.
> • شاهد الأوقات المتاحة فعلًا، والأسعار شاملة الضريبة، وتقييمات من زاروا المكان.
> • أقسام للرجال وأخرى للنساء.
> • احجز لنفسك أو لغيرك، أو لمجموعة من شخصين إلى ستة.
> • زيارة منزلية لدى المنشآت التي تقدمها.
> • مواعيد تراعي أوقات الصلاة ورمضان والأعياد، بالتاريخ الهجري والميلادي.
> • تذكير قبل الموعد، والدفع عند المنشأة.
>
> لأصحاب المنشآت: تقويم وخدمات وفريق وعملاء وباقات في مكان واحد. سجّل منشأتك من التطبيق.

**Description, English**

> Book your appointment in one tap, with no calls and no waiting.
>
> • Barbers, salons, spas, event services, pet clinics, halls and istirahas in Qassim.
> • See the times that are really free, prices with VAT included, and reviews by people who visited.
> • Sections for men and for women.
> • Book for yourself, for someone else, or for a group of two to six.
> • Home visits from businesses that offer them.
> • Times that respect prayer, Ramadan and Eid, with Hijri and Gregorian dates.
> • A reminder before your appointment. You pay at the business.
>
> For businesses: calendar, services, team, clients and packages in one place. Register your business in the app.
