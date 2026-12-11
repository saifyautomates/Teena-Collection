export type SalesChannel = "ONLINE_AND_OFFLINE" | "OFFLINE_ONLY";

export type OrderStatus =
  | "placed"
  | "confirmed"
  | "processing"
  | "packed"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "refunded";

export const ORDER_STATUSES: OrderStatus[] = [
  "placed",
  "confirmed",
  "processing",
  "packed",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
];

export type PaymentStatus = "paid" | "unpaid" | "refunded" | "partially_refunded";

export type PaymentMethod =
  | "Cash"
  | "UPI"
  | "Card"
  | "Split"
  | "COD"
  | "Razorpay"
  | "StoreCredit";

export type ReturnStatus =
  | "requested"
  | "approved"
  | "pickup_scheduled"
  | "received"
  | "qc_passed"
  | "qc_rejected"
  | "refunded"
  | "rejected";

export type CouponDiscountType = "percentage" | "fixed";
export type QueryStatus = "new" | "in_progress" | "resolved" | "closed";
export type QueryPriority = "urgent" | "high" | "normal" | "low";
export type SMSEventType =
  | "online_sale"
  | "offline_pos_sale"
  | "order_cancelled"
  | "pos_return";
export type SMSStatus = "SENT" | "FAILED" | "PENDING";

export type DatePreset =
  | "today"
  | "yesterday"
  | "7d"
  | "30d"
  | "this_month"
  | "all"
  | "custom";

export const RETURN_REASONS = [
  "Size Issue",
  "Defective / Damaged",
  "Wrong Item",
  "Color Mismatch",
  "Customer Changed Mind",
  "Alteration Not Possible",
] as const;

export type ReturnReason = (typeof RETURN_REASONS)[number];

export interface ProductVariant {
  id: string;
  size: string;
  color: string;
  colorHex?: string;
  sku: string;
  barcode: string;
  stock: number;
  priceOverride?: number;
}

export interface ProductGalleryItem {
  url: string;
  color?: string;
  alt?: string;
  isVideo?: boolean;
}

export interface Product {
  id: string;
  sku: string;
  barcode: string;
  name: string;
  slug: string;
  brand: string;
  categoryId: string;
  category: string;
  collectionTag?: string;
  price: number;        // Selling price (INR)
  mrp: number;          // MRP (INR)
  costPrice: number;    // COGS (INR)
  gstRate: number;      // e.g. 5 or 12
  hsnCode: string;      // e.g. "5007", "6204"
  deliveryFee: number;  // 0 = free delivery
  stock: number;        // Total stock (sum of variants if variants.length > 0)
  lowStockAt: number;
  salesChannel: SalesChannel;
  isActive: boolean;    // false = archived
  isFeatured: boolean;
  image: string;
  gallery: ProductGalleryItem[];
  description: string;
  highlights: string[];
  variants: ProductVariant[];
  sectionIds: string[];
  relatedProductIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  tagline: string;
  image: string;
  sortOrder: number;
}

export interface OrderItem {
  productId: string;
  variantId?: string;
  isCustom?: boolean;   // true for POS Quick Custom Items (bypasses catalog stock check)
  name: string;
  sku: string;
  barcode?: string;
  size?: string;
  color?: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  gstRate: number;
  hsnCode: string;
  image?: string;
  returnedQty?: number;
}

export interface OrderShiprocketInfo {
  pushed: boolean;
  shipmentId?: string;
  awb?: string;
  courier?: string;
  pickupScheduledAt?: string;
  trackingStatus?: string;
}

export interface Order {
  id: string;
  orderNumber: string; // e.g., "ORD-1042"
  idempotencyKey?: string;
  channel: "Online" | "WhatsApp";
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerGstin?: string;
  shippingAddress: string;
  items: OrderItem[];
  subtotal: number;
  discountAmount: number;
  couponCode?: string;
  shippingFee: number;
  codFee: number;
  gstTotal: number;
  total: number;
  paymentMethod: "COD" | "Razorpay" | "UPI" | "WhatsApp Pay";
  paymentStatus: PaymentStatus;
  status: OrderStatus;
  stockRestored?: boolean; // prevents double stock restore on repeated cancel/refund
  shiprocket?: OrderShiprocketInfo;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface POSSale {
  id: string;
  invoiceNumber: string; // e.g., "POS-2026-005"
  idempotencyKey?: string;
  tokenNumber: number;
  tabName?: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  customerGstin?: string;
  items: OrderItem[];
  subtotal: number;
  discountType: "none" | "percentage" | "fixed";
  discountValue: number;
  discountAmount: number;
  couponCode?: string;
  couponDiscount?: number;
  creditVoucherCode?: string;
  creditApplied: number;
  gstTotal: number;
  taxableSubtotal?: number;
  roundOff?: number;
  total: number;          // Final billed amount after discounts
  moneyCollected: number; // Cash/UPI/Card collected (excl. store credit)
  paymentMethod: "Cash" | "UPI" | "Card" | "Split" | "Other" | "Due";
  splitBreakdown?: { cash: number; upi: number; card: number };
  cashTendered?: number;
  changeDue?: number;
  balanceDue?: number;
  dueSettledAt?: string;
  dueSettledMethod?: "Cash" | "UPI" | "Card";
  dueCollections?: DueCollectionEntry[];
  returnStatus?: "none" | "partially_returned" | "returned";
  returnedAmount?: number;
  status: "completed" | "voided";
  stockRestored?: boolean;
  voidReason?: string;
  printerTarget: "thermal" | "a4";
  exchangeReturnId?: string;
  exchangeCreditApplied?: number;
  clientExchangeId?: string;
  createdAt: string;
}

export interface DueCollectionEntry {
  id: string;
  amount: number;
  method: "Cash" | "UPI" | "Card";
  collectedAt: string;
  collectedBy: string;
  balanceAfter: number;
  note?: string;
}

export interface ReturnVoucherLedgerEntry {
  id: string;
  type: "CREDIT_ISSUED" | "CREDIT_USED" | "CREDIT_SETTLED" | "BALANCE_ADJUSTED";
  amount: number;
  reference: string;
  note?: string;
  createdAt: string;
}

export interface ReturnVoucher {
  id: string;
  code: string; // "TC-CR-XXXX"
  customerId?: string;
  customerName: string;
  customerPhone: string;
  sourceInvoiceNumber: string;
  originalAmount: number;
  remainingBalance: number;
  status: "active" | "consumed" | "settled";
  ledger: ReturnVoucherLedgerEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface POSReturnItem {
  productId: string;
  variantId?: string;
  isCustom?: boolean;
  name: string;
  sku: string;
  size?: string;
  color?: string;
  quantity: number;
  unitPaidPrice: number;
  unitCost?: number;
  saleItemIndex?: number;
  lineRefund: number;
}

export interface POSReturn {
  id: string;
  returnNumber: string; // "RET-POS-101"
  idempotencyKey?: string;
  posSaleId: string;
  invoiceNumber: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  items: POSReturnItem[];
  totalRefund: number;
  reason: string;
  notes?: string;
  refundMethod: "StoreCredit" | "Cash" | "UPI";
  dueOffsetAmount?: number;
  voucherCode?: string;
  restockItems: boolean;
  exchangeSaleId?: string;
  exchangeCreditApplied?: number;
  clientExchangeId?: string;
  createdAt: string;
}

export interface OnlineReturnItem {
  productId: string;
  variantId?: string;
  name: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  qcStatus?: "pending" | "passed" | "rejected";
  qcInspectedQty?: number;
  qcNote?: string;
}

export interface OnlineReturnRequest {
  id: string;
  returnNumber: string; // "RET-ONL-201"
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  pickupAddress: string;
  reason: string;
  customerComment?: string;
  status: ReturnStatus;
  items: OnlineReturnItem[];
  qcSummary?: string;
  restockOnPass?: boolean;
  stockRestored?: boolean;
  refundAmount: number;
  refundMode?: "OriginalMethod" | "ManualBankUPI" | "StoreCredit";
  refundReference?: string;
  reversePickupAwb?: string;
  reverseCourier?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  customerGstin?: string;
  avatarUrl?: string;
  channel: "Online" | "POS" | "Both";
  totalOrders: number;
  totalSpent: number;
  lastOrderAt?: string;
  createdAt: string;
}

export interface Coupon {
  id: string;
  code: string;
  discountType: CouponDiscountType;
  discountValue: number;
  minimumOrderValue: number;
  maximumDiscount?: number;
  isPublic: boolean;
  isActive: boolean;
  channel: "all" | "online" | "pos";
  usageCount: number;
  totalRevenue: number;
  totalSavings: number;
  createdAt: string;
}

export interface Review {
  id: string;
  productId: string;
  productName: string;
  customerName: string;
  customerPhone?: string;
  rating: 1 | 2 | 3 | 4 | 5;
  title: string;
  comment: string;
  images: string[];
  verifiedPurchase: boolean;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
}

export interface CustomerQuery {
  id: string;
  ticketId: string; // "TKT-1001"
  name: string;
  email: string;
  phone: string;
  orderRef?: string;
  subject: string;
  message: string;
  status: QueryStatus;
  priority: QueryPriority;
  internalNotes: string;
  createdAt: string;
  updatedAt: string;
}

export interface SMSLog {
  id: string;
  eventType: SMSEventType;
  templateId: string;
  recipientPhone: string;
  recipientName: string;
  message: string;
  referenceNumber: string;
  status: SMSStatus;
  providerResponse?: string;
  createdAt: string;
}

export interface HeroSlide {
  id: string;
  type: "image" | "video";
  url: string;
  alt: string;
  headline?: string;
  subheadline?: string;
  ctaLabel?: string;
  ctaHref?: string;
  sortOrder: number;
}

export interface MediaAsset {
  id: string;
  name: string;
  url: string;
  driveFileId?: string;
  type: "image" | "video";
  tags: string[];
  createdAt: string;
}

export interface HomepageSection {
  id: string;
  title: string;
  subtitle: string;
  isVisible: boolean;
  sortOrder: number;
  sourceType: "ALL" | "CATEGORY" | "BESTSELLERS" | "NEW_ARRIVALS" | "DISCOUNTED" | "MANUAL";
  categoryId?: string;
  manualProductIds: string[];
  maxProducts: number;
  showSubtitle: boolean;
  ctaLabel: string;
  ctaHref: string;
  themePreset: string;
  cardStyle: "editorial" | "minimal" | "bordered" | "elevated";
  patternOverlay: "none" | "dots" | "woven" | "jaali";
  customBgColor?: string;
  customTextColor?: string;
  bgImageUrl?: string;
  startsAt?: string;
  endsAt?: string;
}

export interface PolicyPageSection {
  id: string;
  heading: string;
  body: string;
  bullets: string[];
}

export interface PolicyPage {
  slug: "cancellation" | "privacy" | "terms" | "shipping" | "returns";
  title: string;
  lastUpdated: string;
  intro: string;
  sections: PolicyPageSection[];
}

export interface MarketingSettings {
  announcementEnabled: boolean;
  announcementText: string;
  announcementLink: string;
  announcementPreset: string;
  announcementBgColor: string;
  announcementTextColor: string;
  instagramUrl: string;
  facebookUrl: string;
  whatsappNumber: string;
}

export interface StoreSettings {
  brandName: string;
  tagline: string;
  heroTitle: string;
  heroSubtitle: string;
  contactEmail: string;
  ordersEmail: string;
  contactPhone: string;
  whatsappNumber: string;
  storeAddress: string;
  storeHours: string;
  gstin: string;
  mapsUrl: string;
  freeDeliveryEnabled: boolean;
  freeDeliveryThreshold: number;
  standardShippingCharge: number;
  freeDeliveryMessage: string;
  enableOpenBox: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  razorpayEnabled: boolean;
  razorpayLabel: string;
  razorpayKeyId: string;
  razorpayKeySecret: string;
  razorpayWebhookSecret: string;
  shiprocketEnabled: boolean;
  shiprocketPickupLocation: string;
  shiprocketAutoPush: boolean;
  codEnabled: boolean;
  codFee: number;
  codMinOrder: number;
  codMaxOrder: number;
  featureHoverSwap: boolean;
  featurePromoBadges: boolean;
  featureSizeGuide: boolean;
  featureImageMagnifier: boolean;
  featureUrgencyBadges: boolean;
  featureSwatches: boolean;
  featureStickyCart: boolean;
  urgencyDispatchCutoffHour: number;
  defaultLowStockThreshold?: number;
  notificationLowStockAlerts?: boolean;
  notificationPosAlerts?: boolean;
  notificationOrderAlerts?: boolean;
}

export type PublicStoreSettings = Omit<
  StoreSettings,
  "razorpayKeySecret" | "razorpayWebhookSecret"
> & {
  razorpayConfigured?: boolean;
};

export type AdminRole = "super_admin" | "admin" | "manager" | "cashier";

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: AdminRole;
  status: "active" | "invited" | "inactive";
  passwordHash?: string;
  createdAt: string;
}

export interface UserSession {
  id: string;
  publicId?: string;
  userId: string;
  userName: string;
  userEmail: string;
  role: "admin" | "customer";
  deviceType: "desktop" | "mobile" | "tablet";
  browser: string;
  os: string;
  ip: string;
  location: string;
  isCurrentDevice: boolean;
  lastActiveAt: string;
  expiresAt?: string;
}

export interface AdminNotification {
  id: string;
  channel: "online" | "offline_pos" | "system";
  title: string;
  description: string;
  targetTab: string;
  targetSubtab?: string;
  targetFilter?: string;
  entityId?: string;
  isRead: boolean;
  createdAt: string;
}

export interface VisitorLog {
  id: string;
  path: string;
  device: "Mobile" | "Desktop";
  referrer: string;
  city: string;
  durationSec: number;
  createdAt: string;
}

export interface ActivityLog {
  id: string;
  type: "order" | "pos_sale" | "product" | "customer" | "return" | "settings" | "auth";
  title: string;
  detail: string;
  actor: string;
  createdAt: string;
}

export interface HeldPOSCartItem {
  productId: string;
  variantId?: string;
  isCustom?: boolean;
  name: string;
  sku: string;
  barcode?: string;
  size?: string;
  color?: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  gstRate: number;
  hsnCode: string;
  image?: string;
}

export interface HeldPOSCart {
  id: string;
  tabName: string;
  items: HeldPOSCartItem[];
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  customerGstin?: string;
  discountType: "none" | "percentage" | "fixed";
  discountValue: number;
  appliedCouponCode?: string;
  creditVoucherCode?: string;
  finalPaidOverride?: number;
  autoRoundOff?: boolean;
  notes?: string;
  heldAt: string;
}

export interface StoreDatabase {
  products: Product[];
  categories: Category[];
  orders: Order[];
  posSales: POSSale[];
  posReturns: POSReturn[];
  returnVouchers: ReturnVoucher[];
  onlineReturns: OnlineReturnRequest[];
  customers: Customer[];
  coupons: Coupon[];
  reviews: Review[];
  queries: CustomerQuery[];
  smsLogs: SMSLog[];
  heroSlides: HeroSlide[];
  mediaAssets: MediaAsset[];
  homepageSections: HomepageSection[];
  policies: PolicyPage[];
  marketing: MarketingSettings;
  settings: StoreSettings;
  admins: AdminUser[];
  sessions: UserSession[];
  notifications: AdminNotification[];
  visitors: VisitorLog[];
  activities: ActivityLog[];
  heldPosCarts: HeldPOSCart[];
}

export type BulkImportMode = "new_and_update" | "new_only" | "update_only";

export interface BulkImportVariantInput {
  size?: string;
  color?: string;
  colorHex?: string;
  sku?: string;
  barcode?: string;
  stock?: number;
  priceOverride?: number;
}

export interface BulkImportRow {
  sku: string;
  name: string;
  brand?: string;
  category: string;
  collectionTag?: string;
  price: number;
  mrp: number;
  costPrice?: number;
  gstRate?: number;
  hsnCode?: string;
  deliveryFee?: number;
  stock?: number;
  lowStockAt?: number;
  salesChannel?: SalesChannel;
  isActive?: boolean;
  isFeatured?: boolean;
  slug?: string;
  barcode?: string;
  description?: string;
  highlights?: string[];
  imageUrl?: string;
  galleryUrls?: string[];
  sectionIds?: string[];
  variants?: BulkImportVariantInput[];
}

export interface BulkImportResult {
  created: number;
  updated: number;
  skipped: number;
  failed: Array<{ row: number; sku: string; error: string }>;
}

export interface StoreBootstrapPayload {
  products: Product[];
  categories: Category[];
  heroSlides: HeroSlide[];
  homepageSections: HomepageSection[];
  marketing: MarketingSettings;
  settings: PublicStoreSettings;
  reviews: Review[];
  coupons: Coupon[];
  policies: PolicyPage[];
}

export interface AdminBootstrapPayload extends StoreDatabase {
  currentAdmin?: AdminUser | null;
  currentSessionId?: string | null;
}

export interface Gstr1HsnSummaryRow {
  hsnCode: string;
  description: string;
  uqc: string;
  totalQty: number;
  totalValue: number;
  taxableValue: number;
  gstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
}

export interface Gstr1B2BInvoiceRow {
  invoiceNumber: string;
  invoiceDate: string;
  customerName: string;
  customerGstin: string;
  placeOfSupply: string;
  reverseCharge: "N" | "Y";
  invoiceType: "Regular B2B";
  invoiceValue: number;
  taxableValue: number;
  gstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
}

export type ApiResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };
