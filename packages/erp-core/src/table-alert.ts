export const STAFF_ALERT_VIBRATE_PATTERN = [220, 80, 220, 80, 420];

export type StaffTableAlertCopyInput = {
  type?: string;
  tableNumber?: string;
  tableArea?: string;
  waiterName?: string;
  customerName?: string;
};

function tableLabel(tableNumber?: string): string {
  const number = String(tableNumber || '').trim();
  return number ? `Mesa ${number}` : 'Mesa';
}

export function formatStaffTableAlertCopy(alert: StaffTableAlertCopyInput): {
  title: string;
  body: string;
} {
  const mesa = tableLabel(alert.tableNumber);
  const type =
    alert.type === 'bill_payment_online' || alert.type === 'bill_payment_table'
      ? alert.type
      : 'waiter_call';

  let title = `${mesa} está chamando o garçom`;
  if (type === 'bill_payment_online') title = `${mesa} está pagando online`;
  if (type === 'bill_payment_table') title = `${mesa} pediu a conta`;

  const body = alert.waiterName
    ? `Garçom da mesa: ${alert.waiterName}`
    : alert.customerName
      ? `Solicitante: ${alert.customerName}`
      : alert.tableArea
        ? `Área: ${alert.tableArea}`
        : 'Aguardando atendimento na mesa';

  return { title, body };
}