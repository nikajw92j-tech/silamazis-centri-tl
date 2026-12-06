export type AppointmentStatus = 'new' | 'confirmed' | 'rejected' | 'completed';

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  sort_order: number;
  is_active: boolean;
  name_en?: string | null;
  description_en?: string | null;
}

export interface Service {
  id: string;
  category_id: string | null;
  name: string;
  description: string | null;
  duration_minutes: number | null;
  image_url: string | null;
  image_path: string | null;
  is_active: boolean;
  is_featured: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
  name_en?: string | null;
  description_en?: string | null;
}

export type PriceType = 'fixed' | 'range' | 'from';

export interface Price {
  id: string;
  service_id: string;
  label: string | null;
  /** fixed price, or the lower bound for 'range' / 'from' */
  price: number;
  price_type: PriceType;
  /** upper bound — only for 'range' */
  price_max: number | null;
  needs_review: boolean;
  review_note: string | null;
  promo_price: number | null;
  discount_enabled: boolean;
  currency: 'GEL';
  is_public: boolean;
  is_demo: boolean;
  sort_order: number;
  label_en?: string | null;
}

export interface Branch {
  id: string;
  name: string;
  address: string | null;
  phones: string[];
  map_url: string | null;
  map_embed_url: string | null;
  /** Number that WhatsApp booking requests for this branch go to; null = not offered. */
  whatsapp: string | null;
  is_active: boolean;
  sort_order: number;
  name_en?: string | null;
  address_en?: string | null;
}

export interface GalleryItem {
  id: string;
  category_id: string | null;
  title: string | null;
  description: string | null;
  image_url: string;
  storage_path: string | null;
  is_featured: boolean;
  is_visible: boolean;
  sort_order: number;
  created_at: string;
  title_en?: string | null;
  description_en?: string | null;
  /** A photo of the salon itself (migration 0015): own gallery filter, home page "Our Interior". */
  is_interior?: boolean;
}

export interface Appointment {
  id: string;
  customer_name: string;
  phone: string;
  service_id: string | null;
  /** Snapshot of the requested services, "; "-separated when there are several. */
  service_name: string | null;
  /** Every requested service + price option (migration 0010); null for older requests. */
  service_items?: { service_id: string | null; price_id: string | null; name: string }[] | null;
  branch_id?: string | null;
  branch_name?: string | null;
  preferred_date: string;
  preferred_time: string;
  message: string | null;
  status: AppointmentStatus;
  admin_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContactMessage {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  subject: string | null;
  message: string;
  is_read: boolean;
  created_at: string;
}

export interface Settings {
  id: number;
  business_name: string;
  founded_year: number;
  hero_title: string;
  hero_subtitle: string;
  hero_image_url: string | null;
  hero_image_path: string | null;
  about_title: string;
  about_text: string;
  about_image_url: string | null;
  about_image_path: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  opening_hours: string | null;
  contact_note: string | null;
  facebook_url: string | null;
  instagram_url: string | null;
  map_query: string | null;
  booking_start: string;
  booking_end: string;
  booking_interval_min: number;
  booking_max_days: number;
  closed_weekdays: number[];
  show_demo_notice: boolean;
  demo_notice_text: string | null;
  updated_at: string;
  business_name_en?: string | null;
  hero_title_en?: string | null;
  hero_subtitle_en?: string | null;
  about_title_en?: string | null;
  about_text_en?: string | null;
  opening_hours_en?: string | null;
  contact_note_en?: string | null;
}
