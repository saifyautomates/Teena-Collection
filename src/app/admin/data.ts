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

export const INITIAL_PRODUCTS: Product[] = [];

export const INITIAL_ORDERS: Order[] = [];

export const INITIAL_CUSTOMERS: Customer[] = [];
