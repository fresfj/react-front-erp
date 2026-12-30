interface SerialPortInfo {
  usbVendorId?: number;
  usbProductId?: number;
  bluetoothServiceClassId?: number;
}

interface SerialPort {
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  getInfo: () => SerialPortInfo;
}

interface Serial {
  requestPort: (options?: { filters?: Array<{ usbVendorId?: number }> }) => Promise<SerialPort>;
  getPorts: () => Promise<SerialPort[]>;
}

interface BluetoothRemoteGATTCharacteristic {
  properties: { write?: boolean; writeWithoutResponse?: boolean };
  writeValue: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
}

interface BluetoothRemoteGATTService {
  uuid: string;
  getCharacteristics: () => Promise<BluetoothRemoteGATTCharacteristic[]>;
}

interface BluetoothRemoteGATTServer {
  connected: boolean;
  connect: () => Promise<BluetoothRemoteGATTServer>;
  disconnect: () => void;
  getPrimaryServices: () => Promise<BluetoothRemoteGATTService[]>;
}

interface BluetoothDevice {
  id: string;
  name?: string;
  gatt?: BluetoothRemoteGATTServer;
}

interface Bluetooth {
  requestDevice: (options: {
    acceptAllDevices?: boolean;
    optionalServices?: string[];
    filters?: Array<{ services?: string[]; namePrefix?: string }>;
  }) => Promise<BluetoothDevice>;
}

interface Navigator {
  serial?: Serial;
  bluetooth?: Bluetooth;
}
