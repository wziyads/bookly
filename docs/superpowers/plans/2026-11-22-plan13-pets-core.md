# Plan 13 — Pet Clinics Core (Wave 2a) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wave 2's core (spec §1 "pet clinics and grooming: time slot, for a pet", §7 pet clinics, §2 business verification, §11 wave 2): a pet clinic category whose businesses also give a veterinary licence; customers keep pet profiles and book a slot for a pet; grooming services can be priced by pet size. Vaccination records, their access rules and reminders are Plan 14.

**Architecture:** A `pet_clinic` category; `businesses.vet_licence`; a `pets` table owned by the customer (RLS: the owner only) with a private photo bucket; `bookings.pet_id`; `services.size_prices`. `create_booking` takes an optional pet; the business reads the booked pet's basics through `business_bookings`. The app adds "My pets" on Profile, a pet step in the booking flow for pet clinics, size prices in the service editor, the licence field in business sign-up and the admin list.

**Tech Stack:** Supabase Postgres (PGlite), Supabase Storage, Expo (expo-image-picker already used for photos), React Query, i18next.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` §1 (categories table), §2 (verification: "Pet clinics also give their veterinary licence"), §3 anti-goal 4 (pet medical records), privacy section ("pet health records are treated as sensitive"), §7 pet clinics, §8.2 (customer books "for their pets"), §11 wave 2. Category list decision 2 (owner) includes pet clinics. The owner said "keep going".

## Builder's calls

- Category `pet_clinic`: «عيادة بيطرية وتجميل» / "Pet clinic & grooming", sort 4. Pet clinics serve everyone (`serves = 'both'`, set and kept on sign-up; services have no gender rule).
- Veterinary licence: required for `pet_clinic` at sign-up and kept non-empty (letters, digits, `-` and `/`, 3–30 characters, `invalid_licence`); shown to the admin next to the CR; other categories cannot set one.
- Pet profile: name (≤ 40), species (`cat`, `dog`, `bird`, `rabbit`, `other`), breed (≤ 40, optional), birth date (optional, not in the future), sex (`male`, `female`, `unknown`), weight in kg (0.05–150, optional), size (`small`, `medium`, `large`; required — it drives grooming prices), photo (optional, private bucket `pets`, path `<owner id>/<pet id>.jpg`). Up to 20 pets per account.
- Booking for a pet: at a pet clinic the flow asks "which pet" (list + "add a pet") instead of "who"; the booking stores `pet_id`, `person_name` = the pet's name, `for_self = false`, `person_phone` = the booker's phone, `person_gender` = the booker's profile gender (the person who comes; required as for a self booking). Only the pet's owner may book it (`not_your_pet`). Pet clinic services can only be booked for a pet (`pet_required`); other categories refuse a pet (`invalid`).
- Grooming size prices: a service may have `size_prices` `{small, medium, large}` (each 0–10,000 SAR, all three or none); a pet booking's price is the price for the pet's size; the service card shows «من ٥٠ ر.س».
- The clinic sees, on its calendar booking and detail: the pet's name, species, breed, size, age (from the birth date) and sex, plus the booker's phone — only for pets booked with it, only through its bookings.
- Account deletion deletes the person's pets and their photos; their bookings keep the pet's name only (`pet_id` set null).
- Demo: a seeded pet clinic (Buraydah) with a check-up and a size-priced grooming service, and two demo pets for the demo customer.

## Global Constraints

- Arabic first; both languages; Arabic-Indic digits; Arabic counts via `countText` (pets, years/months of age).
- Pet data is sensitive: `pets` closed to everyone but the owner; the clinic reads only through its bookings; never in notifications beyond the pet's name.
- Every existing test stays green; other categories unchanged.
- No live change without the owner's yes.

## Review Focus

1. **Someone else's pet:** booking, reading or changing a pet that is not yours is refused; a clinic never reads a pet it has no booking for. → Task 1.
2. **Pet required / refused:** a pet clinic service without a pet is refused; a barber booking with a pet is refused. → Task 1.
3. **Size price:** a small cat and a large dog get different prices for the same grooming service; a service without size prices uses its price. → Task 1.
4. **Licence:** a pet clinic cannot be created or saved without a valid licence; a barber cannot set one. → Task 1.
5. **Deletion:** deleting the account removes pets and photos, and the clinic's past booking still shows the pet's name. → Task 1.

### Task 1: Database — `0037_pets.sql`

- Category row; `businesses.vet_licence` + guard (with 0019's business-rules trigger pattern); `serves = 'both'` for pet clinics.
- `pets` table (+ RLS owner-only, grants), storage bucket `pets` (private; owner read/write own folder; see how `staff` photos / `business_photos` buckets are set up in earlier migrations and mirror the policy style).
- `bookings.pet_id → pets on delete set null`; `services.size_prices jsonb` with a check.
- `create_booking` (latest in 0034) gains `p_pet_id uuid default null` with the rules above; redefine from the exact text (drop + re-grant as the previous redefinitions did). `slots_on_date` / `available_slots`: pet bookings use the booker's gender (no new argument needed if the app passes the booker's gender — record the ruling).
- `business_bookings` (latest in 0034) adds `pet_id, pet_species, pet_breed, pet_size, pet_sex, pet_birth_date`; `my_bookings` (latest in 0036) adds `pet_id`. Redefine from the exact text.
- `delete_my_account` (latest in 0034) also deletes the person's pets (photos: delete the storage objects under their folder if the existing account-deletion code removes other photos that way; otherwise record the clean-up as a follow-up).
- Admin: the admin businesses list returns `vet_licence` (find the admin listing function).
- Tests `supabase/tests/34-pets.test.mjs`. Commit `feat(db): pet clinics, pets and booking for a pet`.

### Task 2: Data layer and customer screens

Types (`Pet`, `PetInput`, `Service.sizePrices`, `BusinessDetail` category, `MyBooking.petId`), `Backend.listPets/savePet/deletePet/uploadPetPhoto`, booking with `petId`; demo + live + contract (live-safe); Profile «حيواناتي» list and pet editor screen; the booking flow's pet step for pet clinics (replacing "who"), size price on the summary; booking detail shows the pet. Commit `feat(mobile): pets and booking for a pet`.

### Task 3: Business and admin screens

Business sign-up: the licence field for pet clinics; Settings shows it; service editor: size prices (three fields, all or none); calendar card/detail: the pet's basics; admin business list/detail shows the licence. Commit `feat(mobile): pet clinics for businesses and admins`.

### Task 4: Follow-ups and live

- [ ] Follow-ups (Plan 14: vaccination records, access rules, reminders); live only with the owner's yes (push 0037, regenerate types, live tests).
