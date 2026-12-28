import { listSales } from './sales';
import { listOnlineOrders } from './online-orders';
import {
  listCustomers,
  createCustomer,
  updateCustomer,
  normalizeCustomerPhone,
  isAnonymousCustomerName,
  backfillCustomersFromSalesCf,
  customerMissingDeliveryAddress,
} from './customers';

import type { Customer } from './customers';
import type { OnlineOrder } from './online-orders';

// ----------------------------------------------------------------------

type PendingCustomer = {
  name: string;
  zipCode?: string;
  address?: string;
  addressNumber?: string;
  complement?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
};

export function addressFromOnlineOrder(order: OnlineOrder): Omit<PendingCustomer, 'name'> {
  const fields = order.customerAddressFields;
  return {
    zipCode: fields?.cep?.replace(/\D/g, '') || undefined,
    address: fields?.street?.trim() || order.customerAddress?.trim() || undefined,
    addressNumber: fields?.number?.trim() || undefined,
    complement: fields?.complement?.trim() || undefined,
    neighborhood: fields?.neighborhood?.trim() || undefined,
    city: fields?.city?.trim() || undefined,
    state: fields?.state?.trim() || undefined,
  };
}

function hasAddress(address: Omit<PendingCustomer, 'name'>): boolean {
  return Boolean(
    address.zipCode || address.address || address.addressNumber || address.neighborhood || address.city
  );
}

function rememberPending(
  pending: Map<string, PendingCustomer>,
  known: Set<string>,
  phone: string | undefined,
  name: string | undefined,
  address?: Omit<PendingCustomer, 'name'>
) {
  const digits = normalizeCustomerPhone(phone);
  if (digits.length < 10 || known.has(digits)) return;
  if (isAnonymousCustomerName(name)) return;

  const current = pending.get(digits);
  if (!current) {
    pending.set(digits, {
      name: String(name || '').trim(),
      ...address,
    });
    return;
  }

  if (address?.zipCode && !current.zipCode) {
    pending.set(digits, { ...current, ...address });
  } else if (address && hasAddress(address) && !hasAddress(current)) {
    pending.set(digits, { ...current, ...address });
  }
}

function latestAddressByPhone(orders: OnlineOrder[]): Map<string, Omit<PendingCustomer, 'name'>> {
  const byPhone = new Map<string, Omit<PendingCustomer, 'name'>>();
  const sorted = [...orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  sorted.forEach((order) => {
    const digits = normalizeCustomerPhone(order.customerPhone);
    if (digits.length < 10 || byPhone.has(digits)) return;
    const address = addressFromOnlineOrder(order);
    if (hasAddress(address)) byPhone.set(digits, address);
  });
  return byPhone;
}

function latestPhoneFromOrders(customer: Customer, orders: OnlineOrder[]): string {
  const current = normalizeCustomerPhone(customer.phone);
  if (current.length >= 10) return current;

  const sorted = [...orders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const byId = sorted.find((order) => {
    const digits = normalizeCustomerPhone(order.customerPhone);
    return digits.length >= 10 && order.customerId === customer.id;
  });
  if (byId) return normalizeCustomerPhone(byId.customerPhone);

  const customerName = String(customer.name || '')
    .trim()
    .toLowerCase();
  if (!customerName) return '';
  const byName = sorted.find((order) => {
    const digits = normalizeCustomerPhone(order.customerPhone);
    return digits.length >= 10 && String(order.customerName || '').trim().toLowerCase() === customerName;
  });
  return byName ? normalizeCustomerPhone(byName.customerPhone) : '';
}

export async function hydrateCustomerAddressFromOrders(
  enterpriseId: string,
  customer: Customer,
  orders: OnlineOrder[]
): Promise<Customer> {
  const phone = latestPhoneFromOrders(customer, orders);
  const nextPhone = phone.length >= 10 ? phone : customer.phone;
  const withPhone =
    nextPhone && normalizeCustomerPhone(nextPhone) !== normalizeCustomerPhone(customer.phone)
      ? { ...customer, phone: nextPhone }
      : customer;

  if (withPhone.phone && withPhone.phone !== customer.phone) {
    await updateCustomer(enterpriseId, customer.id, { phone: normalizeCustomerPhone(withPhone.phone) });
  }

  if (!customerMissingDeliveryAddress(withPhone)) return withPhone;

  const digits = normalizeCustomerPhone(withPhone.phone);
  const address = latestAddressByPhone(orders).get(digits);
  if (!address) return withPhone;

  await updateCustomer(enterpriseId, customer.id, address);
  return { ...withPhone, ...address };
}

async function fillMissingCustomerPhones(
  enterpriseId: string,
  customers: Customer[],
  orders: OnlineOrder[]
): Promise<Customer[]> {
  const updated = await Promise.all(
    customers.map(async (customer) => {
      if (normalizeCustomerPhone(customer.phone).length >= 10) return customer;
      const phone = latestPhoneFromOrders(customer, orders);
      if (phone.length < 10) return customer;
      await updateCustomer(enterpriseId, customer.id, { phone });
      return { ...customer, phone };
    })
  );
  return updated;
}

async function fillMissingCustomerAddresses(
  enterpriseId: string,
  customers: Customer[],
  orders: OnlineOrder[]
): Promise<void> {
  const addresses = latestAddressByPhone(orders);
  const missing = customers.filter((customer) => customerMissingDeliveryAddress(customer));

  await Promise.all(
    missing.map(async (customer) => {
      const address = addresses.get(normalizeCustomerPhone(customer.phone));
      if (!address) return;
      await updateCustomer(enterpriseId, customer.id, address);
    })
  );
}

async function syncCustomersFromCommerceClient(enterpriseId: string): Promise<void> {
  const [customers, sales, orders] = await Promise.all([
    listCustomers(enterpriseId),
    listSales(enterpriseId).catch(() => []),
    listOnlineOrders(enterpriseId).catch(() => []),
  ]);

  const known = new Set(
    customers
      .map((customer) => normalizeCustomerPhone(customer.phone))
      .filter((digits) => digits.length >= 10)
  );
  const pending = new Map<string, PendingCustomer>();

  sales.forEach((sale) => {
    rememberPending(pending, known, sale.customerPhone, sale.customerName, {
      address: sale.customerAddress,
    });
  });
  orders.forEach((order) => {
    rememberPending(
      pending,
      known,
      order.customerPhone,
      order.customerName,
      addressFromOnlineOrder(order)
    );
  });

  await Promise.all(
    Array.from(pending.entries()).map(([phone, info]) =>
      createCustomer(enterpriseId, {
        name: info.name,
        phone,
        zipCode: info.zipCode,
        address: info.address,
        addressNumber: info.addressNumber,
        complement: info.complement,
        neighborhood: info.neighborhood,
        city: info.city,
        state: info.state,
        currentDebt: 0,
        active: true,
      })
    )
  );

  const refreshed = pending.size > 0 ? await listCustomers(enterpriseId) : customers;
  const withPhones = await fillMissingCustomerPhones(enterpriseId, refreshed, orders);
  await fillMissingCustomerAddresses(enterpriseId, withPhones, orders);
}

export async function syncCustomersFromCommerce(enterpriseId: string): Promise<void> {
  try {
    await backfillCustomersFromSalesCf({ enterpriseId });
  } catch {
    // A função ainda pode não estar publicada; o preenchimento local cobre o cadastro.
  }
  await syncCustomersFromCommerceClient(enterpriseId);
}
