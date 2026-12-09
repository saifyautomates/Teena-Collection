export type Category = "Designer Suits" | "Handloom Sarees" | "Festive & Bridal" | "Everyday Ethnic";

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: Category;
  price: number;
  stock: number;
  size: string;
  active: boolean;
}

export type OrderStatus = "Pending" | "Packed" | "Shipped" | "Delivered" | "Returned";

export interface Order {
  id: string;
  customer: string;
  phone: string;
  channel: "POS" | "Online" | "WhatsApp";
  items: number;
  total: number;
  payment: "UPI" | "Cash" | "Card";
  status: OrderStatus;
  time: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  orders: number;
  totalSpent: number;
  credit: number;
}

export const INITIAL_PRODUCTS: Product[] = [
  {
    id: "p1",
    sku: "TC-SUIT-101",
    name: "Pastel Rose Chanderi Suit Set",
    category: "Designer Suits",
    price: 3499,
    stock: 14,
    size: "M, L, XL",
    active: true,
  },
  {
    id: "p2",
    sku: "TC-SAR-204",
    name: "Mint Organza Handloom Saree",
    category: "Handloom Sarees",
    price: 4899,
    stock: 7,
    size: "Free Size",
    active: true,
  },
  {
    id: "p3",
    sku: "TC-BRD-309",
    name: "Lilac Zardozi Festive Lehenga Suit",
    category: "Festive & Bridal",
    price: 8999,
    stock: 3,
    size: "S, M, L",
    active: true,
  },
  {
    id: "p4",
    sku: "TC-ETH-412",
    name: "Ivory Mulmul Block-Print Kurti",
    category: "Everyday Ethnic",
    price: 1499,
    stock: 28,
    size: "S, M, L, XL",
    active: true,
  },
  {
    id: "p5",
    sku: "TC-SAR-215",
    name: "Champagne Banarasi Silk Saree",
    category: "Handloom Sarees",
    price: 6499,
    stock: 2,
    size: "Free Size",
    active: true,
  },
  {
    id: "p6",
    sku: "TC-SUIT-118",
    name: "Sage Muslin Gotta Patti Suit",
    category: "Designer Suits",
    price: 2999,
    stock: 11,
    size: "M, L",
    active: true,
  },
];

export const INITIAL_ORDERS: Order[] = [
  {
    id: "ORD-1042",
    customer: "Ananya Sharma",
    phone: "+91 98112 34091",
    channel: "POS",
    items: 2,
    total: 8398,
    payment: "UPI",
    status: "Delivered",
    time: "10 mins ago",
  },
  {
    id: "ORD-1041",
    customer: "Priya Verma",
    phone: "+91 98201 77412",
    channel: "WhatsApp",
    items: 1,
    total: 4899,
    payment: "UPI",
    status: "Packed",
    time: "42 mins ago",
  },
  {
    id: "ORD-1040",
    customer: "Meera Nair",
    phone: "+91 97110 88234",
    channel: "Online",
    items: 3,
    total: 11997,
    payment: "Card",
    status: "Pending",
    time: "1 hr ago",
  },
  {
    id: "ORD-1039",
    customer: "Kavita Joshi",
    phone: "+91 99104 55120",
    channel: "POS",
    items: 1,
    total: 1499,
    payment: "Cash",
    status: "Delivered",
    time: "3 hrs ago",
  },
];

export const INITIAL_CUSTOMERS: Customer[] = [
  { id: "c1", name: "Ananya Sharma", phone: "+91 98112 34091", orders: 6, totalSpent: 28450, credit: 500 },
  { id: "c2", name: "Priya Verma", phone: "+91 98201 77412", orders: 3, totalSpent: 14200, credit: 0 },
  { id: "c3", name: "Meera Nair", phone: "+91 97110 88234", orders: 4, totalSpent: 21900, credit: 1200 },
  { id: "c4", name: "Kavita Joshi", phone: "+91 99104 55120", orders: 2, totalSpent: 4998, credit: 0 },
];
