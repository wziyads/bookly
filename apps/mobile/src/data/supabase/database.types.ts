export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      booking_groups: {
        Row: {
          arrangement: string
          booked_by: string | null
          business_id: string
          created_at: string
          id: string
        }
        ComputedFields: never
        Insert: {
          arrangement: string
          booked_by?: string | null
          business_id: string
          created_at?: string
          id?: string
        }
        Update: {
          arrangement?: string
          booked_by?: string | null
          business_id?: string
          created_at?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_groups_booked_by_fkey"
            columns: ["booked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_groups_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      bookings: {
        Row: {
          at_home: boolean
          booked_by: string | null
          business_id: string
          busy_from: string
          busy_until: string
          cancelled_at: string | null
          created_at: string
          ends_at: string
          for_self: boolean
          group_id: string | null
          home_address: string | null
          home_lat: number | null
          home_lng: number | null
          id: string
          late_cancel: boolean
          notes: string
          person_gender: Database["public"]["Enums"]["gender"] | null
          person_name: string
          person_phone: string | null
          pet_id: string | null
          price: number
          room_id: string | null
          section_id: string
          service_id: string
          source: Database["public"]["Enums"]["booking_source"]
          staff_id: string
          starts_at: string
          status: Database["public"]["Enums"]["booking_status"]
          travel_fee: number
        }
        ComputedFields: never
        Insert: {
          at_home?: boolean
          booked_by?: string | null
          business_id: string
          busy_from: string
          busy_until: string
          cancelled_at?: string | null
          created_at?: string
          ends_at: string
          for_self?: boolean
          group_id?: string | null
          home_address?: string | null
          home_lat?: number | null
          home_lng?: number | null
          id?: string
          late_cancel?: boolean
          notes?: string
          person_gender?: Database["public"]["Enums"]["gender"] | null
          person_name: string
          person_phone?: string | null
          pet_id?: string | null
          price: number
          room_id?: string | null
          section_id: string
          service_id: string
          source?: Database["public"]["Enums"]["booking_source"]
          staff_id: string
          starts_at: string
          status?: Database["public"]["Enums"]["booking_status"]
          travel_fee?: number
        }
        Update: {
          at_home?: boolean
          booked_by?: string | null
          business_id?: string
          busy_from?: string
          busy_until?: string
          cancelled_at?: string | null
          created_at?: string
          ends_at?: string
          for_self?: boolean
          group_id?: string | null
          home_address?: string | null
          home_lat?: number | null
          home_lng?: number | null
          id?: string
          late_cancel?: boolean
          notes?: string
          person_gender?: Database["public"]["Enums"]["gender"] | null
          person_name?: string
          person_phone?: string | null
          pet_id?: string | null
          price?: number
          room_id?: string | null
          section_id?: string
          service_id?: string
          source?: Database["public"]["Enums"]["booking_source"]
          staff_id?: string
          starts_at?: string
          status?: Database["public"]["Enums"]["booking_status"]
          travel_fee?: number
        }
        Relationships: [
          {
            foreignKeyName: "bookings_booked_by_fkey"
            columns: ["booked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "booking_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_pet_id_fkey"
            columns: ["pet_id"]
            isOneToOne: false
            referencedRelation: "pets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_section_id_business_id_fkey"
            columns: ["section_id", "business_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id", "business_id"]
          },
          {
            foreignKeyName: "bookings_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_public"
            referencedColumns: ["id"]
          },
        ]
      }
      business_photos: {
        Row: {
          business_id: string
          created_at: string
          id: string
          path: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          path: string
          sort_order?: number
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          path?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "business_photos_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      business_reports: {
        Row: {
          business_id: string
          created_at: string
          handled_at: string | null
          id: string
          reason: string
          reporter_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_id: string
          created_at?: string
          handled_at?: string | null
          id?: string
          reason: string
          reporter_id?: string | null
        }
        Update: {
          business_id?: string
          created_at?: string
          handled_at?: string | null
          id?: string
          reason?: string
          reporter_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "business_reports_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      businesses: {
        Row: {
          address: string
          amenities: string[]
          cancel_free_hours: number
          category_slug: string
          city_id: string
          closes_for_prayer: boolean
          cr_number: string
          created_at: string
          description: string
          description_en: string
          district: string
          district_en: string
          group_bookings: boolean
          hide_staff_photos: boolean
          home_fee: number
          home_radius_km: number
          home_travel_min: number
          home_visits: boolean
          id: string
          jumuah_minutes: number
          lat: number | null
          lng: number | null
          max_days_ahead: number
          min_notice_min: number
          name_ar: string
          name_en: string
          owner_id: string | null
          phone: string | null
          prayer_minutes: number
          serves: Database["public"]["Enums"]["serves"]
          slot_interval_min: number
          status: Database["public"]["Enums"]["business_status"]
          status_changed_at: string | null
          status_note: string
          venue_type: string | null
          vet_licence: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string
          amenities?: string[]
          cancel_free_hours?: number
          category_slug: string
          city_id: string
          closes_for_prayer?: boolean
          cr_number: string
          created_at?: string
          description?: string
          description_en?: string
          district?: string
          district_en?: string
          group_bookings?: boolean
          hide_staff_photos?: boolean
          home_fee?: number
          home_radius_km?: number
          home_travel_min?: number
          home_visits?: boolean
          id?: string
          jumuah_minutes?: number
          lat?: number | null
          lng?: number | null
          max_days_ahead?: number
          min_notice_min?: number
          name_ar: string
          name_en?: string
          owner_id?: string | null
          phone?: string | null
          prayer_minutes?: number
          serves: Database["public"]["Enums"]["serves"]
          slot_interval_min?: number
          status?: Database["public"]["Enums"]["business_status"]
          status_changed_at?: string | null
          status_note?: string
          venue_type?: string | null
          vet_licence?: string | null
        }
        Update: {
          address?: string
          amenities?: string[]
          cancel_free_hours?: number
          category_slug?: string
          city_id?: string
          closes_for_prayer?: boolean
          cr_number?: string
          created_at?: string
          description?: string
          description_en?: string
          district?: string
          district_en?: string
          group_bookings?: boolean
          hide_staff_photos?: boolean
          home_fee?: number
          home_radius_km?: number
          home_travel_min?: number
          home_visits?: boolean
          id?: string
          jumuah_minutes?: number
          lat?: number | null
          lng?: number | null
          max_days_ahead?: number
          min_notice_min?: number
          name_ar?: string
          name_en?: string
          owner_id?: string | null
          phone?: string | null
          prayer_minutes?: number
          serves?: Database["public"]["Enums"]["serves"]
          slot_interval_min?: number
          status?: Database["public"]["Enums"]["business_status"]
          status_changed_at?: string | null
          status_note?: string
          venue_type?: string | null
          vet_licence?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "businesses_category_slug_fkey"
            columns: ["category_slug"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["slug"]
          },
          {
            foreignKeyName: "businesses_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "cities"
            referencedColumns: ["id"]
          },
        ]
      }
      calendar_periods: {
        Row: {
          adjusted: boolean
          ends_on: string
          hijri_year: number
          id: string
          kind: Database["public"]["Enums"]["period_kind"]
          starts_on: string
        }
        ComputedFields: never
        Insert: {
          adjusted?: boolean
          ends_on: string
          hijri_year: number
          id?: string
          kind: Database["public"]["Enums"]["period_kind"]
          starts_on: string
        }
        Update: {
          adjusted?: boolean
          ends_on?: string
          hijri_year?: number
          id?: string
          kind?: Database["public"]["Enums"]["period_kind"]
          starts_on?: string
        }
        Relationships: []
      }
      categories: {
        Row: {
          name_ar: string
          name_en: string
          slug: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          name_ar: string
          name_en: string
          slug: string
          sort_order?: number
        }
        Update: {
          name_ar?: string
          name_en?: string
          slug?: string
          sort_order?: number
        }
        Relationships: []
      }
      cities: {
        Row: {
          id: string
          lat: number
          lng: number
          name_ar: string
          name_en: string
          slug: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          lat: number
          lng: number
          name_ar: string
          name_en: string
          slug: string
        }
        Update: {
          id?: string
          lat?: number
          lng?: number
          name_ar?: string
          name_en?: string
          slug?: string
        }
        Relationships: []
      }
      client_notes: {
        Row: {
          business_id: string
          note: string
          phone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          note?: string
          phone: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          note?: string
          phone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_notes_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          attempts: number
          body: string | null
          booking_id: string | null
          business_id: string | null
          channel: string
          claimed_at: string | null
          created_at: string
          data: NonNullable<Json>
          id: string
          kind: Database["public"]["Enums"]["notification_kind"]
          last_error: string | null
          pet_record_id: string | null
          phone: string | null
          push_request: number | null
          send_after: string
          sent_at: string | null
          sms_request: number | null
          status: string
          user_id: string | null
          venue_booking_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          body?: string | null
          booking_id?: string | null
          business_id?: string | null
          channel: string
          claimed_at?: string | null
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          kind: Database["public"]["Enums"]["notification_kind"]
          last_error?: string | null
          pet_record_id?: string | null
          phone?: string | null
          push_request?: number | null
          send_after?: string
          sent_at?: string | null
          sms_request?: number | null
          status?: string
          user_id?: string | null
          venue_booking_id?: string | null
        }
        Update: {
          attempts?: number
          body?: string | null
          booking_id?: string | null
          business_id?: string | null
          channel?: string
          claimed_at?: string | null
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          kind?: Database["public"]["Enums"]["notification_kind"]
          last_error?: string | null
          pet_record_id?: string | null
          phone?: string | null
          push_request?: number | null
          send_after?: string
          sent_at?: string | null
          sms_request?: number | null
          status?: string
          user_id?: string | null
          venue_booking_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notifications_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_pet_record_id_fkey"
            columns: ["pet_record_id"]
            isOneToOne: false
            referencedRelation: "pet_records"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_venue_booking_id_fkey"
            columns: ["venue_booking_id"]
            isOneToOne: false
            referencedRelation: "venue_bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      package_uses: {
        Row: {
          booking_id: string
          id: string
          package_id: string
          used_at: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          id?: string
          package_id: string
          used_at?: string
        }
        Update: {
          booking_id?: string
          id?: string
          package_id?: string
          used_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "package_uses_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "package_uses_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "packages"
            referencedColumns: ["id"]
          },
        ]
      }
      packages: {
        Row: {
          business_id: string
          closed_at: string | null
          created_at: string
          expires_on: string | null
          id: string
          note: string
          person_name: string
          phone: string | null
          service_id: string
          sessions_total: number
          sessions_used: number
        }
        ComputedFields: never
        Insert: {
          business_id: string
          closed_at?: string | null
          created_at?: string
          expires_on?: string | null
          id?: string
          note?: string
          person_name?: string
          phone?: string | null
          service_id: string
          sessions_total: number
          sessions_used?: number
        }
        Update: {
          business_id?: string
          closed_at?: string | null
          created_at?: string
          expires_on?: string | null
          id?: string
          note?: string
          person_name?: string
          phone?: string | null
          service_id?: string
          sessions_total?: number
          sessions_used?: number
        }
        Relationships: [
          {
            foreignKeyName: "packages_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "packages_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
        ]
      }
      pet_records: {
        Row: {
          business_id: string | null
          created_at: string
          given_on: string
          id: string
          kind: string
          name: string
          next_due: string | null
          note: string
          pet_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_id?: string | null
          created_at?: string
          given_on: string
          id?: string
          kind: string
          name: string
          next_due?: string | null
          note?: string
          pet_id: string
          updated_at?: string
        }
        Update: {
          business_id?: string | null
          created_at?: string
          given_on?: string
          id?: string
          kind?: string
          name?: string
          next_due?: string | null
          note?: string
          pet_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pet_records_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pet_records_pet_id_fkey"
            columns: ["pet_id"]
            isOneToOne: false
            referencedRelation: "pets"
            referencedColumns: ["id"]
          },
        ]
      }
      pets: {
        Row: {
          birth_date: string | null
          breed: string | null
          created_at: string
          id: string
          name: string
          owner_id: string
          photo_path: string | null
          sex: string
          size: string
          species: string
          weight_kg: number | null
        }
        ComputedFields: never
        Insert: {
          birth_date?: string | null
          breed?: string | null
          created_at?: string
          id?: string
          name: string
          owner_id?: string
          photo_path?: string | null
          sex?: string
          size: string
          species: string
          weight_kg?: number | null
        }
        Update: {
          birth_date?: string | null
          breed?: string | null
          created_at?: string
          id?: string
          name?: string
          owner_id?: string
          photo_path?: string | null
          sex?: string
          size?: string
          species?: string
          weight_kg?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pets_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      prayer_times: {
        Row: {
          asr: string
          city_id: string
          day: string
          dhuhr: string
          fajr: string
          isha: string
          maghrib: string
        }
        ComputedFields: never
        Insert: {
          asr: string
          city_id: string
          day: string
          dhuhr: string
          fajr: string
          isha: string
          maghrib: string
        }
        Update: {
          asr?: string
          city_id?: string
          day?: string
          dhuhr?: string
          fajr?: string
          isha?: string
          maghrib?: string
        }
        Relationships: [
          {
            foreignKeyName: "prayer_times_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "cities"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          consented_at: string | null
          created_at: string
          full_name: string
          gender: Database["public"]["Enums"]["gender"] | null
          hijri_first: boolean
          id: string
          is_admin: boolean
          locale: string
          phone: string | null
        }
        ComputedFields: never
        Insert: {
          consented_at?: string | null
          created_at?: string
          full_name?: string
          gender?: Database["public"]["Enums"]["gender"] | null
          hijri_first?: boolean
          id: string
          is_admin?: boolean
          locale?: string
          phone?: string | null
        }
        Update: {
          consented_at?: string | null
          created_at?: string
          full_name?: string
          gender?: Database["public"]["Enums"]["gender"] | null
          hijri_first?: boolean
          id?: string
          is_admin?: boolean
          locale?: string
          phone?: string | null
        }
        Relationships: []
      }
      push_messages: {
        Row: {
          idx: number
          notification_id: string
          request_id: number
          token: string
        }
        ComputedFields: never
        Insert: {
          idx: number
          notification_id: string
          request_id: number
          token: string
        }
        Update: {
          idx?: number
          notification_id?: string
          request_id?: number
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_messages_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      push_tokens: {
        Row: {
          platform: string
          token: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          platform: string
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          platform?: string
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      review_blocks: {
        Row: {
          created_at: string
          profile_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          profile_id: string
        }
        Update: {
          created_at?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_blocks_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      review_reports: {
        Row: {
          created_at: string
          handled_at: string | null
          id: string
          reason: string
          reporter_id: string | null
          review_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          handled_at?: string | null
          id?: string
          reason: string
          reporter_id?: string | null
          review_id: string
        }
        Update: {
          created_at?: string
          handled_at?: string | null
          id?: string
          reason?: string
          reporter_id?: string | null
          review_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "review_reports_review_id_fkey"
            columns: ["review_id"]
            isOneToOne: false
            referencedRelation: "reviews"
            referencedColumns: ["id"]
          },
        ]
      }
      review_words: {
        Row: {
          word: string
        }
        ComputedFields: never
        Insert: {
          word: string
        }
        Update: {
          word?: string
        }
        Relationships: []
      }
      reviews: {
        Row: {
          author_id: string
          body: string
          booking_id: string
          business_id: string
          created_at: string
          hidden: boolean
          id: string
          rating: number
          replied_at: string | null
          reply: string | null
          reply_locked: boolean
        }
        ComputedFields: never
        Insert: {
          author_id: string
          body?: string
          booking_id: string
          business_id: string
          created_at?: string
          hidden?: boolean
          id?: string
          rating: number
          replied_at?: string | null
          reply?: string | null
          reply_locked?: boolean
        }
        Update: {
          author_id?: string
          body?: string
          booking_id?: string
          business_id?: string
          created_at?: string
          hidden?: boolean
          id?: string
          rating?: number
          replied_at?: string | null
          reply?: string | null
          reply_locked?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "reviews_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      rooms: {
        Row: {
          active: boolean
          business_id: string
          id: string
          name: string
          section_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          business_id: string
          id?: string
          name: string
          section_id: string
        }
        Update: {
          active?: boolean
          business_id?: string
          id?: string
          name?: string
          section_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rooms_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rooms_section_id_business_id_fkey"
            columns: ["section_id", "business_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
      sections: {
        Row: {
          business_id: string
          capacity: number | null
          gender: Database["public"]["Enums"]["gender"]
          id: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          capacity?: number | null
          gender: Database["public"]["Enums"]["gender"]
          id?: string
        }
        Update: {
          business_id?: string
          capacity?: number | null
          gender?: Database["public"]["Enums"]["gender"]
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sections_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      services: {
        Row: {
          active: boolean
          buffer_min: number
          business_id: string
          duration_min: number
          home_visit: boolean
          id: string
          kind: string
          name_ar: string
          name_en: string
          needs_room: boolean
          price: number
          same_gender_staff: boolean
          section_id: string
          size_prices: Json | null
          through_prayer: boolean
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          buffer_min?: number
          business_id: string
          duration_min: number
          home_visit?: boolean
          id?: string
          kind?: string
          name_ar: string
          name_en?: string
          needs_room?: boolean
          price: number
          same_gender_staff?: boolean
          section_id: string
          size_prices?: Json | null
          through_prayer?: boolean
        }
        Update: {
          active?: boolean
          buffer_min?: number
          business_id?: string
          duration_min?: number
          home_visit?: boolean
          id?: string
          kind?: string
          name_ar?: string
          name_en?: string
          needs_room?: boolean
          price?: number
          same_gender_staff?: boolean
          section_id?: string
          size_prices?: Json | null
          through_prayer?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "services_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "services_section_id_business_id_fkey"
            columns: ["section_id", "business_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
      shift_overrides: {
        Row: {
          day: string
          end_time: string
          id: string
          staff_id: string
          start_time: string
        }
        ComputedFields: never
        Insert: {
          day: string
          end_time: string
          id?: string
          staff_id: string
          start_time: string
        }
        Update: {
          day?: string
          end_time?: string
          id?: string
          staff_id?: string
          start_time?: string
        }
        Relationships: [
          {
            foreignKeyName: "shift_overrides_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_overrides_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_public"
            referencedColumns: ["id"]
          },
        ]
      }
      shifts: {
        Row: {
          end_time: string
          id: string
          schedule: Database["public"]["Enums"]["schedule_kind"]
          staff_id: string
          start_time: string
          weekday: number
        }
        ComputedFields: never
        Insert: {
          end_time: string
          id?: string
          schedule?: Database["public"]["Enums"]["schedule_kind"]
          staff_id: string
          start_time: string
          weekday: number
        }
        Update: {
          end_time?: string
          id?: string
          schedule?: Database["public"]["Enums"]["schedule_kind"]
          staff_id?: string
          start_time?: string
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "shifts_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_public"
            referencedColumns: ["id"]
          },
        ]
      }
      staff: {
        Row: {
          active: boolean
          business_id: string
          gender: Database["public"]["Enums"]["gender"]
          id: string
          invite_declined_at: string | null
          name: string
          phone: string | null
          photo_path: string | null
          profile_id: string | null
          section_id: string
          show_photo: boolean
          title: string
          title_en: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          business_id: string
          gender: Database["public"]["Enums"]["gender"]
          id?: string
          invite_declined_at?: string | null
          name: string
          phone?: string | null
          photo_path?: string | null
          profile_id?: string | null
          section_id: string
          show_photo?: boolean
          title?: string
          title_en?: string
        }
        Update: {
          active?: boolean
          business_id?: string
          gender?: Database["public"]["Enums"]["gender"]
          id?: string
          invite_declined_at?: string | null
          name?: string
          phone?: string | null
          photo_path?: string | null
          profile_id?: string | null
          section_id?: string
          show_photo?: boolean
          title?: string
          title_en?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_section_id_business_id_fkey"
            columns: ["section_id", "business_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
      staff_services: {
        Row: {
          service_id: string
          staff_id: string
        }
        ComputedFields: never
        Insert: {
          service_id: string
          staff_id: string
        }
        Update: {
          service_id?: string
          staff_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_services_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_services_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_services_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_public"
            referencedColumns: ["id"]
          },
        ]
      }
      storage_cleanup: {
        Row: {
          attempts: number
          bucket: string
          last_error: string | null
          path: string
          queued_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          bucket?: string
          last_error?: string | null
          path: string
          queued_at?: string
        }
        Update: {
          attempts?: number
          bucket?: string
          last_error?: string | null
          path?: string
          queued_at?: string
        }
        Relationships: []
      }
      time_off: {
        Row: {
          business_id: string
          ends_at: string
          id: string
          reason: string
          staff_id: string | null
          starts_at: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          ends_at: string
          id?: string
          reason?: string
          staff_id?: string | null
          starts_at: string
        }
        Update: {
          business_id?: string
          ends_at?: string
          id?: string
          reason?: string
          staff_id?: string | null
          starts_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "time_off_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_off_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_off_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_public"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_addons: {
        Row: {
          active: boolean
          business_id: string
          created_at: string
          id: string
          name_ar: string
          name_en: string
          per_guest: boolean
          price: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          business_id: string
          created_at?: string
          id?: string
          name_ar: string
          name_en?: string
          per_guest?: boolean
          price: number
        }
        Update: {
          active?: boolean
          business_id?: string
          created_at?: string
          id?: string
          name_ar?: string
          name_en?: string
          per_guest?: boolean
          price?: number
        }
        Relationships: [
          {
            foreignKeyName: "venue_addons_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_booking_addons: {
        Row: {
          addon_id: string
          amount: number
          booking_id: string
          name_ar: string
          name_en: string
          per_guest: boolean
          quantity: number
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          addon_id: string
          amount: number
          booking_id: string
          name_ar: string
          name_en?: string
          per_guest: boolean
          quantity: number
          unit_price: number
        }
        Update: {
          addon_id?: string
          amount?: number
          booking_id?: string
          name_ar?: string
          name_en?: string
          per_guest?: boolean
          quantity?: number
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "venue_booking_addons_addon_id_fkey"
            columns: ["addon_id"]
            isOneToOne: false
            referencedRelation: "venue_addons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venue_booking_addons_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "venue_bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_booking_sections: {
        Row: {
          booking_id: string
          business_id: string
          ends_at: string
          price: number
          section_id: string
          starts_at: string
          status: Database["public"]["Enums"]["booking_status"]
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          business_id: string
          ends_at: string
          price: number
          section_id: string
          starts_at: string
          status: Database["public"]["Enums"]["booking_status"]
        }
        Update: {
          booking_id?: string
          business_id?: string
          ends_at?: string
          price?: number
          section_id?: string
          starts_at?: string
          status?: Database["public"]["Enums"]["booking_status"]
        }
        Relationships: [
          {
            foreignKeyName: "venue_booking_sections_booking_id_business_id_status_start_fkey"
            columns: [
              "booking_id",
              "business_id",
              "status",
              "starts_at",
              "ends_at",
            ]
            isOneToOne: false
            referencedRelation: "venue_bookings"
            referencedColumns: [
              "id",
              "business_id",
              "status",
              "starts_at",
              "ends_at",
            ]
          },
          {
            foreignKeyName: "venue_booking_sections_section_id_business_id_fkey"
            columns: ["section_id", "business_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
      venue_bookings: {
        Row: {
          booked_by: string | null
          business_id: string
          cancelled_at: string | null
          created_at: string
          ends_at: string
          event_date: string
          guests: number
          id: string
          late_cancel: boolean
          notes: string
          person_name: string
          person_phone: string | null
          price_lines: NonNullable<Json>
          session_id: string
          session_name_ar: string
          session_name_en: string
          starts_at: string
          status: Database["public"]["Enums"]["booking_status"]
          terms_accepted_at: string | null
          terms_id: string | null
          total: number
        }
        ComputedFields: never
        Insert: {
          booked_by?: string | null
          business_id: string
          cancelled_at?: string | null
          created_at?: string
          ends_at: string
          event_date: string
          guests: number
          id?: string
          late_cancel?: boolean
          notes?: string
          person_name: string
          person_phone?: string | null
          price_lines?: NonNullable<Json>
          session_id: string
          session_name_ar: string
          session_name_en?: string
          starts_at: string
          status?: Database["public"]["Enums"]["booking_status"]
          terms_accepted_at?: string | null
          terms_id?: string | null
          total: number
        }
        Update: {
          booked_by?: string | null
          business_id?: string
          cancelled_at?: string | null
          created_at?: string
          ends_at?: string
          event_date?: string
          guests?: number
          id?: string
          late_cancel?: boolean
          notes?: string
          person_name?: string
          person_phone?: string | null
          price_lines?: NonNullable<Json>
          session_id?: string
          session_name_ar?: string
          session_name_en?: string
          starts_at?: string
          status?: Database["public"]["Enums"]["booking_status"]
          terms_accepted_at?: string | null
          terms_id?: string | null
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "venue_bookings_booked_by_fkey"
            columns: ["booked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venue_bookings_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venue_bookings_session_id_business_id_fkey"
            columns: ["session_id", "business_id"]
            isOneToOne: false
            referencedRelation: "venue_sessions"
            referencedColumns: ["id", "business_id"]
          },
          {
            foreignKeyName: "venue_bookings_terms_id_business_id_fkey"
            columns: ["terms_id", "business_id"]
            isOneToOne: false
            referencedRelation: "venue_terms"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
      venue_price_overrides: {
        Row: {
          business_id: string
          closed: boolean
          created_at: string
          ends_on: string
          id: string
          label: string
          price: number | null
          section_id: string | null
          session_id: string | null
          starts_on: string
        }
        ComputedFields: never
        Insert: {
          business_id: string
          closed?: boolean
          created_at?: string
          ends_on: string
          id?: string
          label?: string
          price?: number | null
          section_id?: string | null
          session_id?: string | null
          starts_on: string
        }
        Update: {
          business_id?: string
          closed?: boolean
          created_at?: string
          ends_on?: string
          id?: string
          label?: string
          price?: number | null
          section_id?: string | null
          session_id?: string | null
          starts_on?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_price_overrides_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venue_price_overrides_section_id_business_id_fkey"
            columns: ["section_id", "business_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id", "business_id"]
          },
          {
            foreignKeyName: "venue_price_overrides_session_id_business_id_fkey"
            columns: ["session_id", "business_id"]
            isOneToOne: false
            referencedRelation: "venue_sessions"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
      venue_prices: {
        Row: {
          business_id: string
          section_id: string
          session_id: string
          weekday_price: number
          weekend_price: number
        }
        ComputedFields: never
        Insert: {
          business_id: string
          section_id: string
          session_id: string
          weekday_price: number
          weekend_price: number
        }
        Update: {
          business_id?: string
          section_id?: string
          session_id?: string
          weekday_price?: number
          weekend_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "venue_prices_section_id_business_id_fkey"
            columns: ["section_id", "business_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id", "business_id"]
          },
          {
            foreignKeyName: "venue_prices_session_id_business_id_fkey"
            columns: ["session_id", "business_id"]
            isOneToOne: false
            referencedRelation: "venue_sessions"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
      venue_sessions: {
        Row: {
          active: boolean
          business_id: string
          created_at: string
          end_time: string
          id: string
          name_ar: string
          name_en: string
          start_time: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          business_id: string
          created_at?: string
          end_time: string
          id?: string
          name_ar: string
          name_en?: string
          start_time: string
        }
        Update: {
          active?: boolean
          business_id?: string
          created_at?: string
          end_time?: string
          id?: string
          name_ar?: string
          name_en?: string
          start_time?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_sessions_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_terms: {
        Row: {
          body: string
          business_id: string
          created_at: string
          id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          body: string
          business_id: string
          created_at?: string
          id?: string
          version: number
        }
        Update: {
          body?: string
          business_id?: string
          created_at?: string
          id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "venue_terms_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      waiting_days: {
        Row: {
          at_home: boolean
          checked_at: string | null
          created_at: string
          day: string
          for_self: boolean
          id: string
          person_gender: Database["public"]["Enums"]["gender"]
          service_id: string
          staff_id: string | null
          told_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          at_home?: boolean
          checked_at?: string | null
          created_at?: string
          day: string
          for_self?: boolean
          id?: string
          person_gender: Database["public"]["Enums"]["gender"]
          service_id: string
          staff_id?: string | null
          told_at?: string | null
          user_id: string
        }
        Update: {
          at_home?: boolean
          checked_at?: string | null
          created_at?: string
          day?: string
          for_self?: boolean
          id?: string
          person_gender?: Database["public"]["Enums"]["gender"]
          service_id?: string
          staff_id?: string | null
          told_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "waiting_days_service_id_fkey"
            columns: ["service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waiting_days_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waiting_days_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waiting_days_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      staff_public: {
        Row: {
          business_id: string | null
          gender: Database["public"]["Enums"]["gender"] | null
          id: string | null
          name: string | null
          photo_path: string | null
          section_id: string | null
          title: string | null
          title_en: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "staff_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_section_id_business_id_fkey"
            columns: ["section_id", "business_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
    }
    Functions: {
      _ar_appointments: { Args: { n: number }; Returns: string }
      _ar_norm: { Args: { p: string }; Returns: string }
      _bidi_iso: { Args: { p_en: boolean; p_text: string }; Returns: string }
      _bidi_line: { Args: { p_en: boolean; p_text: string }; Returns: string }
      _booking_conflict: {
        Args: {
          p_business_id: string
          p_busy_until: string
          p_source: Database["public"]["Enums"]["booking_source"]
          p_staff_active: boolean
          p_staff_id: string
          p_start: string
          p_status: Database["public"]["Enums"]["booking_status"]
        }
        Returns: boolean
      }
      _booking_end: {
        Args: { p_service_id: string; p_start: string }
        Returns: string
      }
      _cleanup_post: { Args: Record<PropertyKey, never>; Returns: number }
      _cleanup_settle: {
        Args: { p_bucket: string; p_done: string[]; p_failed?: Json }
        Returns: number
      }
      _client_phone: { Args: { p: string }; Returns: string }
      _day_state: {
        Args: {
          p_at_home: boolean
          p_day: string
          p_person_gender: Database["public"]["Enums"]["gender"]
          p_service_id: string
          p_staff_id: string
        }
        Returns: string
      }
      _distance_km: {
        Args: { p_lat1: number; p_lat2: number; p_lng1: number; p_lng2: number }
        Returns: number
      }
      _district_key: { Args: { p: string }; Returns: string }
      _first_free_slot: {
        Args: {
          p_business_id: string
          p_day: string
          p_person_gender: Database["public"]["Enums"]["gender"]
        }
        Returns: string
      }
      _first_name: { Args: { p: string }; Returns: string }
      _free_room: {
        Args: { p_busy_until: string; p_section_id: string; p_start: string }
        Returns: string
      }
      _group_assign: { Args: { p_ok: Json }; Returns: string[] }
      _group_candidates: {
        Args: {
          p_gender: Database["public"]["Enums"]["gender"]
          p_grid: boolean
          p_service_id: string
          p_start: string
        }
        Returns: {
          code: string
          n: number
          staff_id: string
        }[]
      }
      _group_match: {
        Args: { p_ok: Json; p_used?: string[] }
        Returns: string[]
      }
      _group_rooms_ok: {
        Args: { p_services: string[]; p_start: string }
        Returns: boolean
      }
      _group_services: {
        Args: { p_arrangement: string; p_business_id: string; p_people: Json }
        Returns: string[]
      }
      _group_starts: {
        Args: { p_arrangement: string; p_services: string[]; p_start: string }
        Returns: string[]
      }
      _group_told: {
        Args: {
          p_booking: string
          p_group: string
          p_kind: Database["public"]["Enums"]["notification_kind"]
        }
        Returns: boolean
      }
      _hijri_parts: {
        Args: { p_day: string }
        Returns: Record<string, unknown>
      }
      _http_post: { Args: { p_body: Json; p_url: string }; Returns: number }
      _http_response: {
        Args: { p_id: number }
        Returns: {
          body: Json
          status_code: number
        }[]
      }
      _notif_day: {
        Args: { p_day: string; p_locale: string; p_now: string }
        Returns: string
      }
      _notif_text: {
        Args: { p_id: string; p_now: string }
        Returns: {
          body: string
          open: string
          title: string
        }[]
      }
      _notif_when: {
        Args: { p_at: string; p_locale: string; p_now: string }
        Returns: string
      }
      _notif_words: {
        Args: { p_id: string; p_now: string }
        Returns: {
          body: string
          open: string
          title: string
        }[]
      }
      _on_grid: {
        Args: { p_interval_min: number; p_staff_id: string; p_start: string }
        Returns: boolean
      }
      _pet_record_superseded: { Args: { p_id: string }; Returns: boolean }
      _photo_path_id: {
        Args: { p_kind: string; p_path: string }
        Returns: string
      }
      _prayer_data_ok: {
        Args: { p_business_id: string; p_from: string; p_to: string }
        Returns: boolean
      }
      _prayer_windows: {
        Args: { p_business_id: string; p_from: string; p_to: string }
        Returns: {
          win_end: string
          win_start: string
        }[]
      }
      _project_url: { Args: Record<PropertyKey, never>; Returns: string }
      _queue: {
        Args: {
          p_after: string
          p_booking: string
          p_business: string
          p_channel: string
          p_data?: Json
          p_kind: Database["public"]["Enums"]["notification_kind"]
          p_phone: string
          p_user: string
        }
        Returns: undefined
      }
      _queue_venue: {
        Args: {
          p_after: string
          p_booking: string
          p_business: string
          p_channel: string
          p_kind: Database["public"]["Enums"]["notification_kind"]
          p_phone: string
          p_user: string
        }
        Returns: undefined
      }
      _retry_push: {
        Args: { p_error: string; p_req: number }
        Returns: undefined
      }
      _retry_sms: {
        Args: { p_error: string; p_id: string }
        Returns: undefined
      }
      _review_text_ok: { Args: { p: string }; Returns: boolean }
      _secret: { Args: { p_name: string }; Returns: string }
      _secret_since: { Args: { p_name: string }; Returns: string }
      _slot_check: {
        Args: {
          p_at_home?: boolean
          p_person_gender: Database["public"]["Enums"]["gender"]
          p_service_id: string
          p_staff_id: string
          p_start: string
        }
        Returns: string
      }
      _sms_post: {
        Args: { p_body: string; p_recipient: string }
        Returns: number
      }
      _staff_shifts: {
        Args: { p_day: string; p_staff_id: string }
        Returns: {
          shift_end: string
          shift_start: string
        }[]
      }
      _venue_for_owner: { Args: { p_business_id: string }; Returns: undefined }
      _venue_price: {
        Args: { p_date: string; p_section_id: string; p_session_id: string }
        Returns: {
          kind: string
          price: number
        }[]
      }
      _venue_section_free: {
        Args: { p_from: string; p_section_id: string; p_to: string }
        Returns: boolean
      }
      _venue_times: {
        Args: { p_date: string; p_end: string; p_start: string }
        Returns: Record<string, unknown>
      }
      _venue_unavailable: {
        Args: { p_business_id: string; p_end: string; p_start: string }
        Returns: boolean
      }
      _waiting_booked: {
        Args: {
          p_day: string
          p_for_self: boolean
          p_service_id: string
          p_user: string
        }
        Returns: boolean
      }
      admin_business_reports: {
        Args: Record<PropertyKey, never>
        Returns: {
          business_id: string
          name_ar: string
          name_en: string
          reasons: string[]
          reports: number
        }[]
      }
      admin_businesses: {
        Args: { p_status?: Database["public"]["Enums"]["business_status"] }
        Returns: {
          business_id: string
          category_slug: string
          city_id: string
          cr_number: string
          created_at: string
          district: string
          district_en: string
          name_ar: string
          name_en: string
          owner_name: string
          owner_phone: string
          phone: string
          photos: number
          serves: Database["public"]["Enums"]["serves"]
          services: number
          staff: number
          status: Database["public"]["Enums"]["business_status"]
          status_changed_at: string
          status_note: string
          upcoming: number
          venue_type: string
          vet_licence: string
        }[]
      }
      admin_keep_business: {
        Args: { p_business_id: string }
        Returns: undefined
      }
      admin_keep_review: { Args: { p_review_id: string }; Returns: undefined }
      admin_remove_reply: { Args: { p_review_id: string }; Returns: undefined }
      admin_reviews: {
        Args: {
          p_hidden?: boolean
          p_limit?: number
          p_offset?: number
          p_reported?: boolean
        }
        Returns: {
          author: string
          author_blocked: boolean
          body: string
          business_id: string
          business_name_ar: string
          business_name_en: string
          created_at: string
          hidden: boolean
          rating: number
          reasons: string[]
          reply: string
          reports: number
          review_id: string
          service_name_ar: string
          service_name_en: string
        }[]
      }
      admin_save_category: {
        Args: { p_name_ar: string; p_name_en: string; p_slug: string }
        Returns: undefined
      }
      admin_save_city: {
        Args: {
          p_id: string
          p_lat: number
          p_lng: number
          p_name_ar: string
          p_name_en: string
          p_prayer?: Json
          p_slug: string
        }
        Returns: string
      }
      admin_set_business_status: {
        Args: {
          p_business_id: string
          p_cr_number?: string
          p_name_ar?: string
          p_note?: string
          p_status: Database["public"]["Enums"]["business_status"]
          p_vet_licence?: string
        }
        Returns: undefined
      }
      admin_set_period: {
        Args: { p_ends_on: string; p_id: string; p_starts_on: string }
        Returns: undefined
      }
      admin_set_review_hidden: {
        Args: { p_hidden: boolean; p_review_id: string }
        Returns: undefined
      }
      admin_set_reviewer_blocked: {
        Args: { p_blocked: boolean; p_review_id: string }
        Returns: undefined
      }
      answer_staff_invite: {
        Args: { p_accept: boolean; p_staff_id: string }
        Returns: undefined
      }
      available_slots: {
        Args: {
          p_at_home?: boolean
          p_day: string
          p_person_gender: Database["public"]["Enums"]["gender"]
          p_service_id: string
          p_staff_id?: string
        }
        Returns: {
          slot_end: string
          slot_start: string
          staff_ids: string[]
        }[]
      }
      business_bookings: {
        Args: {
          p_business_id: string
          p_from: string
          p_include_cancelled?: boolean
          p_staff_id?: string
          p_to: string
        }
        Returns: {
          at_home: boolean
          busy_from: string
          busy_until: string
          conflict: boolean
          ends_at: string
          group_id: string
          group_size: number
          home_address: string
          home_lat: number
          home_lng: number
          id: string
          late_cancel: boolean
          notes: string
          person_first_name: string
          person_gender: Database["public"]["Enums"]["gender"]
          person_name: string
          person_phone: string
          pet_birth_date: string
          pet_breed: string
          pet_id: string
          pet_sex: string
          pet_size: string
          pet_species: string
          price: number
          room_id: string
          service_id: string
          service_name_ar: string
          service_name_en: string
          site_visit: boolean
          source: Database["public"]["Enums"]["booking_source"]
          staff_id: string
          staff_name: string
          starts_at: string
          status: Database["public"]["Enums"]["booking_status"]
          travel_fee: number
        }[]
      }
      business_clients: {
        Args: {
          p_business_id: string
          p_limit?: number
          p_offset?: number
          p_search?: string
        }
        Returns: {
          last_visit: string
          name: string
          no_shows: number
          note: string
          phone: string
          upcoming: number
          visitor: boolean
          visits: number
        }[]
      }
      business_packages: {
        Args: { p_business_id: string; p_phone?: string }
        Returns: {
          closed: boolean
          created_at: string
          expires_on: string
          note: string
          package_id: string
          person_name: string
          phone: string
          service_id: string
          service_name_ar: string
          service_name_en: string
          sessions_left: number
          sessions_total: number
          sessions_used: number
        }[]
      }
      business_reviews: {
        Args: { p_business_id: string; p_limit?: number; p_offset?: number }
        Returns: {
          author: string
          body: string
          created_at: string
          rating: number
          replied_at: string
          reply: string
          review_id: string
          service_name_ar: string
          service_name_en: string
        }[]
      }
      business_venue_bookings: {
        Args: {
          p_business_id: string
          p_from: string
          p_include_cancelled?: boolean
          p_to: string
        }
        Returns: {
          cancelled_at: string
          created_at: string
          ends_at: string
          event_date: string
          guests: number
          id: string
          late_cancel: boolean
          notes: string
          person_first_name: string
          person_name: string
          person_phone: string
          price_lines: Json
          session_id: string
          session_name_ar: string
          session_name_en: string
          starts_at: string
          status: Database["public"]["Enums"]["booking_status"]
          terms_accepted_at: string
          terms_version: number
          total: number
        }[]
      }
      cleanup_notifications: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      client_history: {
        Args: { p_business_id: string; p_phone: string }
        Returns: {
          at_home: boolean
          busy_from: string
          busy_until: string
          conflict: boolean
          ends_at: string
          home_address: string
          home_lat: number
          home_lng: number
          id: string
          late_cancel: boolean
          notes: string
          person_first_name: string
          person_gender: Database["public"]["Enums"]["gender"]
          person_name: string
          person_phone: string
          pet_id: string
          pet_species: string
          price: number
          room_id: string
          service_id: string
          service_name_ar: string
          service_name_en: string
          source: Database["public"]["Enums"]["booking_source"]
          staff_id: string
          staff_name: string
          starts_at: string
          status: Database["public"]["Enums"]["booking_status"]
          travel_fee: number
        }[]
      }
      client_venue_history: {
        Args: { p_business_id: string; p_phone: string }
        Returns: {
          cancelled_at: string
          created_at: string
          ends_at: string
          event_date: string
          guests: number
          id: string
          late_cancel: boolean
          notes: string
          person_first_name: string
          person_name: string
          person_phone: string
          price_lines: Json
          session_id: string
          session_name_ar: string
          session_name_en: string
          starts_at: string
          status: Database["public"]["Enums"]["booking_status"]
          terms_accepted_at: string
          terms_version: number
          total: number
        }[]
      }
      clinic_pet_records: {
        Args: { p_business_id: string; p_pet_id: string }
        Returns: {
          added_by_owner: boolean
          business_id: string
          clinic_name_ar: string
          clinic_name_en: string
          created_at: string
          editable: boolean
          given_on: string
          id: string
          kind: string
          name: string
          next_due: string
          note: string
          pet_id: string
          updated_at: string
        }[]
      }
      close_business: { Args: { p_business_id: string }; Returns: number }
      close_package: { Args: { p_id: string }; Returns: undefined }
      closing_summary: {
        Args: { p_business_id: string }
        Returns: {
          packages: number
          upcoming: number
        }[]
      }
      collect_push_results: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      collect_sms_results: { Args: Record<PropertyKey, never>; Returns: number }
      create_booking: {
        Args: {
          p_at_home?: boolean
          p_home_address?: string
          p_home_lat?: number
          p_home_lng?: number
          p_notes?: string
          p_person_gender?: Database["public"]["Enums"]["gender"]
          p_person_name?: string
          p_person_phone?: string
          p_pet_id?: string
          p_service_id: string
          p_staff_id?: string
          p_start: string
        }
        Returns: string
      }
      create_group_booking: {
        Args: {
          p_arrangement: string
          p_business_id: string
          p_notes?: string
          p_people: Json
          p_start: string
        }
        Returns: string
      }
      create_venue_booking: {
        Args: {
          p_addons?: Json
          p_business_id: string
          p_date: string
          p_expected_total?: number
          p_guests: number
          p_notes?: string
          p_section_ids: string[]
          p_session_id: string
          p_terms_id?: string
        }
        Returns: string
      }
      create_walk_in: {
        Args: {
          p_person_name?: string
          p_person_phone?: string
          p_service_id: string
          p_size?: string
          p_staff_id: string
          p_start?: string
        }
        Returns: string
      }
      day_is_full: {
        Args: {
          p_at_home?: boolean
          p_day: string
          p_person_gender: Database["public"]["Enums"]["gender"]
          p_service_id: string
          p_staff_id?: string
        }
        Returns: boolean
      }
      delete_my_account: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      delete_my_review: { Args: { p_review_id: string }; Returns: undefined }
      delete_pet_record: { Args: { p_id: string }; Returns: undefined }
      delete_venue_override: { Args: { p_id: string }; Returns: undefined }
      dispatch_notifications: { Args: { p_limit?: number }; Returns: number }
      enqueue_daily_agenda: { Args: { p_day: string }; Returns: number }
      enqueue_pet_reminders: { Args: { p_day: string }; Returns: number }
      group_slots: {
        Args: {
          p_arrangement: string
          p_business_id: string
          p_date: string
          p_people: Json
        }
        Returns: {
          start_at: string
        }[]
      }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_business_owner: { Args: { p_business_id: string }; Returns: boolean }
      is_business_staff: { Args: { p_business_id: string }; Returns: boolean }
      is_business_visible: { Args: { p_business_id: string }; Returns: boolean }
      leave_staff: { Args: { p_staff_id: string }; Returns: undefined }
      my_bookings: {
        Args: { p_limit?: number; p_offset?: number; p_upcoming?: boolean }
        Returns: {
          at_home: boolean
          business_id: string
          business_name_ar: string
          business_name_en: string
          business_phone: string
          busy_from: string
          cancel_free_hours: number
          district: string
          district_en: string
          ends_at: string
          for_self: boolean
          group_arrangement: string
          group_id: string
          group_size: number
          home_address: string
          home_lat: number
          home_lng: number
          id: string
          late_cancel: boolean
          notes: string
          person_name: string
          pet_id: string
          price: number
          service_name_ar: string
          service_name_en: string
          site_visit: boolean
          staff_name: string
          starts_at: string
          status: Database["public"]["Enums"]["booking_status"]
          travel_fee: number
        }[]
      }
      my_businesses: {
        Args: Record<PropertyKey, never>
        Returns: {
          business_id: string
          name_ar: string
          name_en: string
          role: string
          staff_id: string
          status: Database["public"]["Enums"]["business_status"]
          status_note: string
        }[]
      }
      my_packages: {
        Args: Record<PropertyKey, never>
        Returns: {
          business_id: string
          business_name_ar: string
          business_name_en: string
          expires_on: string
          package_id: string
          service_name_ar: string
          service_name_en: string
          sessions_left: number
          sessions_total: number
        }[]
      }
      my_pet_records: {
        Args: { p_pet_id: string }
        Returns: {
          added_by_owner: boolean
          business_id: string
          clinic_name_ar: string
          clinic_name_en: string
          created_at: string
          editable: boolean
          given_on: string
          id: string
          kind: string
          name: string
          next_due: string
          note: string
          pet_id: string
          updated_at: string
        }[]
      }
      my_review: {
        Args: { p_booking_id: string }
        Returns: {
          body: string
          created_at: string
          hidden: boolean
          rating: number
          replied_at: string
          reply: string
          review_id: string
        }[]
      }
      my_reviewable_bookings: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      my_staff_invites: {
        Args: Record<PropertyKey, never>
        Returns: {
          business_id: string
          business_name_ar: string
          business_name_en: string
          staff_id: string
          staff_name: string
        }[]
      }
      my_venue_bookings: {
        Args: { p_limit?: number; p_offset?: number; p_upcoming?: boolean }
        Returns: {
          business_id: string
          business_name_ar: string
          business_name_en: string
          business_phone: string
          cancel_free_hours: number
          cancelled_at: string
          created_at: string
          district: string
          district_en: string
          ends_at: string
          event_date: string
          guests: number
          id: string
          late_cancel: boolean
          notes: string
          price_lines: Json
          session_id: string
          session_name_ar: string
          session_name_en: string
          starts_at: string
          status: Database["public"]["Enums"]["booking_status"]
          terms_accepted_at: string
          terms_id: string
          terms_version: number
          total: number
          venue_type: string
        }[]
      }
      my_waiting: {
        Args: Record<PropertyKey, never>
        Returns: {
          at_home: boolean
          business_id: string
          business_name_ar: string
          business_name_en: string
          day: string
          for_self: boolean
          id: string
          person_gender: Database["public"]["Enums"]["gender"]
          service_id: string
          service_name_ar: string
          service_name_en: string
          staff_id: string
          staff_name: string
          told: boolean
        }[]
      }
      next_free_slots: {
        Args: {
          p_business_ids: string[]
          p_days?: number
          p_person_gender: Database["public"]["Enums"]["gender"]
        }
        Returns: {
          business_id: string
          slot_start: string
        }[]
      }
      normalize_phone: { Args: { p: string }; Returns: string }
      owner_reviews: {
        Args: { p_business_id: string; p_limit?: number; p_offset?: number }
        Returns: {
          author: string
          body: string
          created_at: string
          hidden: boolean
          rating: number
          replied_at: string
          reply: string
          review_id: string
          service_name_ar: string
          service_name_en: string
        }[]
      }
      pet_photo_writable: { Args: { p_path: string }; Returns: boolean }
      photo_insertable: { Args: { p_path: string }; Returns: boolean }
      photo_readable: { Args: { p_path: string }; Returns: boolean }
      photo_writable: { Args: { p_path: string }; Returns: boolean }
      publish_venue_terms: {
        Args: { p_body: string; p_business_id: string }
        Returns: string
      }
      register_push_token: {
        Args: { p_platform: string; p_token: string }
        Returns: undefined
      }
      reply_to_review: {
        Args: { p_reply: string; p_review_id: string }
        Returns: undefined
      }
      report_business: {
        Args: { p_business_id: string; p_reason: string }
        Returns: undefined
      }
      report_review: {
        Args: { p_reason: string; p_review_id: string }
        Returns: undefined
      }
      resubmit_business: { Args: { p_business_id: string }; Returns: undefined }
      review_summaries: {
        Args: { p_business_ids: string[] }
        Returns: {
          average: number
          business_id: string
          reviews: number
        }[]
      }
      save_clinic_record: {
        Args: {
          p_business_id: string
          p_given_on: string
          p_id?: string
          p_kind: string
          p_name: string
          p_next_due?: string
          p_note?: string
          p_pet_id: string
        }
        Returns: string
      }
      save_package: {
        Args: {
          p_business_id: string
          p_expires_on?: string
          p_name: string
          p_note?: string
          p_phone: string
          p_service_id: string
          p_sessions: number
        }
        Returns: string
      }
      save_pet_record: {
        Args: {
          p_given_on: string
          p_id?: string
          p_kind: string
          p_name: string
          p_next_due?: string
          p_note?: string
          p_pet_id: string
        }
        Returns: string
      }
      save_venue_addon: {
        Args: {
          p_active?: boolean
          p_business_id: string
          p_id?: string
          p_name_ar: string
          p_name_en: string
          p_per_guest: boolean
          p_price: number
        }
        Returns: string
      }
      save_venue_override: {
        Args: {
          p_business_id: string
          p_closed: boolean
          p_ends_on: string
          p_id?: string
          p_label?: string
          p_price: number
          p_section_id: string
          p_session_id: string
          p_starts_on: string
        }
        Returns: string
      }
      save_venue_prices: {
        Args: {
          p_section_id: string
          p_session_id: string
          p_weekday_price: number
          p_weekend_price: number
        }
        Returns: undefined
      }
      save_venue_section: {
        Args: { p_capacity: number; p_section_id: string }
        Returns: undefined
      }
      save_venue_session: {
        Args: {
          p_active?: boolean
          p_business_id: string
          p_end_time: string
          p_id?: string
          p_name_ar: string
          p_name_en: string
          p_start_time: string
        }
        Returns: string
      }
      search_businesses: {
        Args: {
          p_category?: string
          p_city_id?: string
          p_day?: string
          p_district?: string
          p_female_staff?: boolean
          p_home_visit?: boolean
          p_limit?: number
          p_max_price?: number
          p_min_rating?: number
          p_offset?: number
          p_person_gender?: Database["public"]["Enums"]["gender"]
          p_query?: string
        }
        Returns: {
          business_id: string
          category_slug: string
          city_id: string
          cover_path: string
          district: string
          district_en: string
          has_female_staff: boolean
          min_price: number
          name_ar: string
          name_en: string
          serves: Database["public"]["Enums"]["serves"]
        }[]
      }
      search_districts: {
        Args: { p_city_id: string }
        Returns: {
          district: string
          district_en: string
        }[]
      }
      set_booking_status: {
        Args: {
          p_booking_id: string
          p_status: Database["public"]["Enums"]["booking_status"]
        }
        Returns: undefined
      }
      set_client_note: {
        Args: { p_business_id: string; p_note: string; p_phone: string }
        Returns: undefined
      }
      set_my_photo_visible: {
        Args: { p_staff_id: string; p_visible: boolean }
        Returns: undefined
      }
      set_service_staff: {
        Args: { p_service_id: string; p_staff_ids: string[] }
        Returns: undefined
      }
      set_site_visits: {
        Args: {
          p_business_id: string
          p_minutes?: number
          p_on: boolean
          p_staff_ids?: string[]
        }
        Returns: undefined
      }
      set_staff_services: {
        Args: { p_service_ids: string[]; p_staff_id: string }
        Returns: undefined
      }
      set_staff_shifts: {
        Args: {
          p_schedule: Database["public"]["Enums"]["schedule_kind"]
          p_shifts: Json
          p_staff_id: string
        }
        Returns: undefined
      }
      set_venue_booking_status: {
        Args: {
          p_id: string
          p_status: Database["public"]["Enums"]["booking_status"]
        }
        Returns: undefined
      }
      slots_on_date: {
        Args: {
          p_at_home?: boolean
          p_date: string
          p_person_gender: Database["public"]["Enums"]["gender"]
          p_service_id: string
          p_staff_id?: string
        }
        Returns: {
          slot_end: string
          slot_start: string
          staff_ids: string[]
        }[]
      }
      staff_business_id: { Args: { p_staff_id: string }; Returns: string }
      stop_waiting: { Args: { p_id: string }; Returns: undefined }
      submit_review: {
        Args: { p_body?: string; p_booking_id: string; p_rating: number }
        Returns: string
      }
      tell_waiting: { Args: { p_limit?: number }; Returns: number }
      unregister_push_token: { Args: { p_token: string }; Returns: undefined }
      venue_availability: {
        Args: { p_business_id: string; p_date: string }
        Returns: {
          capacity: number
          end_time: string
          ends_at: string
          free: boolean
          price: number
          price_kind: string
          reason: string
          section_gender: Database["public"]["Enums"]["gender"]
          section_id: string
          session_id: string
          session_name_ar: string
          session_name_en: string
          start_time: string
          starts_at: string
        }[]
      }
      wait_for_day: {
        Args: {
          p_at_home: boolean
          p_day: string
          p_for_self: boolean
          p_person_gender: Database["public"]["Enums"]["gender"]
          p_service_id: string
          p_staff_id: string
        }
        Returns: string
      }
    }
    Enums: {
      booking_source: "app" | "walk_in"
      booking_status:
        | "pending_payment"
        | "confirmed"
        | "completed"
        | "no_show"
        | "cancelled_by_customer"
        | "cancelled_by_business"
      business_status:
        | "pending"
        | "approved"
        | "rejected"
        | "suspended"
        | "closed"
      gender: "male" | "female"
      notification_kind:
        | "booking_confirmed"
        | "guest_booked"
        | "reminder_24h"
        | "reminder_2h"
        | "cancelled_by_business"
        | "new_booking"
        | "cancelled_by_customer"
        | "daily_agenda"
        | "business_approved"
        | "business_rejected"
        | "business_suspended"
        | "review_request"
        | "pet_due_7d"
        | "pet_due_today"
        | "business_pending"
        | "review_reported"
        | "business_reported"
        | "waiting_open"
      period_kind: "ramadan" | "eid_fitr" | "eid_adha"
      schedule_kind: "regular" | "ramadan"
      serves: "men" | "women" | "both"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      booking_source: ["app", "walk_in"],
      booking_status: [
        "pending_payment",
        "confirmed",
        "completed",
        "no_show",
        "cancelled_by_customer",
        "cancelled_by_business",
      ],
      business_status: [
        "pending",
        "approved",
        "rejected",
        "suspended",
        "closed",
      ],
      gender: ["male", "female"],
      notification_kind: [
        "booking_confirmed",
        "guest_booked",
        "reminder_24h",
        "reminder_2h",
        "cancelled_by_business",
        "new_booking",
        "cancelled_by_customer",
        "daily_agenda",
        "business_approved",
        "business_rejected",
        "business_suspended",
        "review_request",
        "pet_due_7d",
        "pet_due_today",
        "business_pending",
        "review_reported",
        "business_reported",
        "waiting_open",
      ],
      period_kind: ["ramadan", "eid_fitr", "eid_adha"],
      schedule_kind: ["regular", "ramadan"],
      serves: ["men", "women", "both"],
    },
  },
} as const
