import { encodeEscPosTicket, extractTicketTextFromElement } from './escpos';
import {
  DEFAULT_PRINTER,
  readPrinterSettings,
  writePrinterSettings,
  type PrinterSettings,
} from './printer-storage';
import {
  detectPrinterApisFromWindow,
  isUserCancelledHardwarePrompt,
  resolvePrinterFallbackMessage,
} from './printer-capabilities';

// ----------------------------------------------------------------------

const BLE_OPTIONAL_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
];

let activeSerialPort: SerialPort | null = null;
let activeBluetoothDevice: BluetoothDevice | null = null;

export type PrinterConnectResult =
  | { ok: true; settings: PrinterSettings }
  | { ok: false; cancelled: boolean; message: string };

function nowIso() {
  return new Date().toISOString();
}

function serialPortLabel(port: SerialPort): string {
  const info = port.getInfo();
  if (info.usbVendorId) {
    return `Impressora USB (${info.usbVendorId.toString(16)}:${(info.usbProductId || 0).toString(16)})`;
  }
  if (info.bluetoothServiceClassId) {
    return 'Impressora do PC (Bluetooth / porta COM)';
  }
  return 'Impressora serial / COM';
}

async function openSerialPort(port: SerialPort): Promise<void> {
  if (port.writable) return;
  try {
    await port.open({ baudRate: 9600 });
  } catch {
    await port.open({ baudRate: 115200 });
  }
}

async function writeSerial(port: SerialPort, payload: Uint8Array): Promise<void> {
  await openSerialPort(port);
  if (!port.writable) {
    throw new Error('A porta serial não está pronta para escrita.');
  }
  const writer = port.writable.getWriter();
  try {
    await writer.write(payload);
  } finally {
    writer.releaseLock();
  }
}

async function findWritableCharacteristic(
  device: BluetoothDevice
): Promise<BluetoothRemoteGATTCharacteristic> {
  const server = device.gatt?.connected ? device.gatt : await device.gatt?.connect();
  if (!server) {
    throw new Error('Não foi possível conectar ao Bluetooth da impressora.');
  }

  const services = await server.getPrimaryServices();
  const characteristics = (
    await Promise.all(services.map((service) => service.getCharacteristics()))
  ).flat();

  const preferred = characteristics.find(
    (item) => item.properties.write || item.properties.writeWithoutResponse
  );

  if (!preferred) {
    throw new Error('A impressora Bluetooth não expôs um canal de escrita.');
  }
  return preferred;
}

async function writeBluetooth(device: BluetoothDevice, payload: Uint8Array): Promise<void> {
  const characteristic = await findWritableCharacteristic(device);
  const chunkSize = 100;
  const offsets = Array.from({ length: Math.ceil(payload.length / chunkSize) }, (_, i) => i * chunkSize);

  await offsets.reduce<Promise<void>>(async (prev, offset) => {
    await prev;
    const chunk = payload.slice(offset, offset + chunkSize);
    if (characteristic.properties.writeWithoutResponse && characteristic.writeValueWithoutResponse) {
      await characteristic.writeValueWithoutResponse(chunk);
    } else {
      await characteristic.writeValue(chunk);
    }
  }, Promise.resolve());
}

export async function connectUsbSerialPrinter(): Promise<PrinterConnectResult> {
  const support = detectPrinterApisFromWindow();
  if (!support.serial || !navigator.serial) {
    return { ok: false, cancelled: false, message: resolvePrinterFallbackMessage('serial', support) };
  }

  try {
    const port = await navigator.serial.requestPort();
    await openSerialPort(port);
    activeSerialPort = port;
    const settings: PrinterSettings = {
      kind: 'serial',
      name: serialPortLabel(port),
      verifiedAt: nowIso(),
    };
    writePrinterSettings(settings);
    return { ok: true, settings };
  } catch (error) {
    if (isUserCancelledHardwarePrompt(error)) {
      return { ok: false, cancelled: true, message: 'Seleção de impressora USB cancelada.' };
    }
    return {
      ok: false,
      cancelled: false,
      message: 'Não foi possível conectar à impressora USB/COM.',
    };
  }
}

export async function connectPairedSerialPrinter(): Promise<PrinterConnectResult> {
  return connectUsbSerialPrinter();
}

export async function connectBluetoothPrinter(): Promise<PrinterConnectResult> {
  const support = detectPrinterApisFromWindow();
  if (!support.bluetooth || !navigator.bluetooth) {
    return {
      ok: false,
      cancelled: false,
      message: resolvePrinterFallbackMessage('bluetooth', support),
    };
  }

  try {
    const device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: BLE_OPTIONAL_SERVICES,
    });
    await device.gatt?.connect();
    activeBluetoothDevice = device;
    const settings: PrinterSettings = {
      kind: 'bluetooth',
      name: device.name || 'Impressora Bluetooth 58mm',
      bluetoothId: device.id,
      verifiedAt: nowIso(),
    };
    writePrinterSettings(settings);
    return { ok: true, settings };
  } catch (error) {
    if (isUserCancelledHardwarePrompt(error)) {
      return { ok: false, cancelled: true, message: 'Seleção de impressora Bluetooth cancelada.' };
    }
    return {
      ok: false,
      cancelled: false,
      message: 'Não foi possível conectar à impressora Bluetooth.',
    };
  }
}

export function connectDriverPrinter(): PrinterSettings {
  const settings: PrinterSettings = {
    ...DEFAULT_PRINTER,
    verifiedAt: nowIso(),
  };
  writePrinterSettings(settings);
  return settings;
}

export async function restoreSerialPrinterIfPossible(): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.serial) return;
  const settings = readPrinterSettings();
  if (settings.kind !== 'serial') return;
  try {
    const ports = await navigator.serial.getPorts();
    if (ports[0]) {
      activeSerialPort = ports[0];
    }
  } catch {
    // Permission may have been revoked; printing will ask again.
  }
}

export type PrintTicketOptions = {
  elementId?: string;
  text?: string;
};

export async function printTicketWithSelectedPrinter(
  options: PrintTicketOptions = {}
): Promise<{ used: PrinterSettings['kind']; fallbackToDriver: boolean }> {
  const settings = readPrinterSettings();
  const element =
    typeof document !== 'undefined' && options.elementId
      ? document.getElementById(options.elementId)
      : null;
  const text = options.text || extractTicketTextFromElement(element);

  if (settings.kind === 'driver') {
    window.print();
    return { used: 'driver', fallbackToDriver: false };
  }

  const payload = encodeEscPosTicket(text || 'TESTE DE IMPRESSAO');

  try {
    if (settings.kind === 'serial') {
      if (!activeSerialPort && navigator.serial) {
        const ports = await navigator.serial.getPorts();
        activeSerialPort = ports[0] || null;
      }
      if (!activeSerialPort) {
        const connected = await connectUsbSerialPrinter();
        if (!connected.ok) {
          throw new Error(connected.message);
        }
      }
      if (!activeSerialPort) {
        throw new Error('Nenhuma porta serial ativa.');
      }
      await writeSerial(activeSerialPort, payload);
      writePrinterSettings({ ...settings, verifiedAt: nowIso() });
      return { used: 'serial', fallbackToDriver: false };
    }

    if (!activeBluetoothDevice) {
      throw new Error('Reconecte a impressora Bluetooth para imprimir.');
    }
    await writeBluetooth(activeBluetoothDevice, payload);
    writePrinterSettings({ ...settings, verifiedAt: nowIso() });
    return { used: 'bluetooth', fallbackToDriver: false };
  } catch {
    window.print();
    return { used: 'driver', fallbackToDriver: true };
  }
}
