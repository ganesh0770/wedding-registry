export interface User {
  id: string;
  email: string;
  full_name: string;
  avatar_url: string | null;
  bio: string | null;
<<<<<<< HEAD
  is_workspace_guest: boolean;
  role: "user" | "admin" | "super_admin";
  suspended_at: string | null;
  suspension_reason: string | null;
  is_impersonating: boolean;
  impersonated_by_name: string | null;
=======
>>>>>>> 60364347db061f0f906d586eef43c19987a28f4d
  created_at: string;
}

export interface GiftItem {
  id: string;
  wedding_id: string;
  title: string;
  description: string | null;
  category: string;
  image_url: string | null;
  external_url: string | null;
  price_hint: string | null;
  allow_group_contribution: boolean;
  is_claimed: boolean;
  claimed_by_user_id: string | null;
  claimed_by_name: string | null;
  claimed_by_email?: string | null;
  claimed_message: string | null;
  claimed_at: string | null;
  sort_order: number;
  created_at: string;
}

export interface ClaimedGiftSummary extends GiftItem {
  wedding_slug: string;
  wedding_couple_names: string;
}

export interface WeddingSummary {
  id: string;
  owner_id: string;
  slug: string;
  couple_names: string;
  wedding_date: string | null;
  venue_note: string | null;
  welcome_message: string | null;
  theme_preset: string;
  created_at: string;
  updated_at: string;
  total_gifts: number;
  claimed_gifts: number;
}

export interface WeddingDetail extends WeddingSummary {
  is_owner: boolean;
  gifts: GiftItem[];
}

export interface ProfileActivity {
  owned_weddings: WeddingSummary[];
  claimed_gifts: ClaimedGiftSummary[];
}
