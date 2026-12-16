export interface SupplierAdapter {
  id: string;
  name: string;
  searchProducts(query: string): Promise<Array<{ sku: string; name: string; priceCents?: number; availability?: string }>>;
}

export class FixtureSupplierAdapter implements SupplierAdapter {
  id = 'fixture-supplier';
  name = 'Fixture Supplier';
  async searchProducts(query: string) {
    return [{ sku: 'FIX-001', name: `Fixture result for ${query}`, priceCents: 1299, availability: 'in_stock' }];
  }
}

export interface ManufacturerAdapter {
  id: string;
  name: string;
  lookupBySerial(serial: string): Promise<{ serial: string; model?: string; docs?: string[] }>;
}

export class FixtureManufacturerAdapter implements ManufacturerAdapter {
  id = 'fixture-oem';
  name = 'Fixture Manufacturer';
  async lookupBySerial(serial: string) { return { serial, model: 'FixtureModel', docs: ['manual.pdf'] }; }
}
