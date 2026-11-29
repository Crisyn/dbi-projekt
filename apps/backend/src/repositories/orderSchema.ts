import type { Document } from 'mongodb';
import type { EmbeddedOrder } from '@dbi/shared';

export const ORDER_JSON_SCHEMA: Document = {
  $jsonSchema: {
    bsonType: 'object',
    required: ['orderNumber', 'orderDate', 'status', 'shippingCity', 'totalCents', 'customer', 'items'],
    properties: {
      orderNumber: {
        bsonType: 'string',
        minLength: 3,
        description: 'orderNumber must be a non-empty string'
      },
      orderDate: {
        bsonType: 'date',
        description: 'orderDate must be a valid BSON Date'
      },
      status: {
        enum: ['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED'],
        description: 'status must be one of PENDING, PAID, SHIPPED, DELIVERED, CANCELLED'
      },
      shippingCity: {
        bsonType: 'string',
        minLength: 1
      },
      totalCents: {
        bsonType: 'number',
        minimum: 0,
        description: 'totalCents must be >= 0'
      },
      auditVersion: {
        bsonType: 'number',
        minimum: 1
      },
      customer: {
        bsonType: 'object',
        required: ['customerId', 'email', 'fullName', 'country', 'tier'],
        properties: {
          customerId: { bsonType: 'string' },
          email: { bsonType: 'string', pattern: '^.+@.+\\..+$' },
          fullName: { bsonType: 'string', minLength: 1 },
          country: { bsonType: 'string', minLength: 2, maxLength: 8 },
          tier: { enum: ['STANDARD', 'PRO', 'VIP'] }
        }
      },
      items: {
        bsonType: 'array',
        minItems: 1,
        items: {
          bsonType: 'object',
          required: ['productId', 'sku', 'name', 'category', 'quantity', 'unitPriceCents', 'lineTotalCents'],
          properties: {
            productId: { bsonType: 'string' },
            sku: { bsonType: 'string' },
            name: { bsonType: 'string' },
            category: { bsonType: 'string' },
            quantity: { bsonType: 'number', minimum: 1 },
            unitPriceCents: { bsonType: 'number', minimum: 0 },
            lineTotalCents: { bsonType: 'number', minimum: 0 },
            tags: {
              bsonType: 'array',
              items: { bsonType: 'string' }
            }
          }
        }
      }
    }
  }
};

export interface ViolationTestSpec {
  name: string;
  description: string;
  payload: Record<string, unknown>;
}

export function buildValidSampleOrder(suffix = Date.now()): EmbeddedOrder {
  return {
    orderNumber: `ORD-TEST-${suffix}`,
    orderDate: new Date(),
    status: 'PENDING',
    shippingCity: 'Vienna',
    totalCents: 12900,
    auditVersion: 1,
    customer: {
      customerId: 'cust-test-001',
      email: 'test.user@example.com',
      fullName: 'Test User',
      country: 'AT',
      tier: 'PRO'
    },
    items: [
      {
        productId: 'prod-test-001',
        sku: 'SKU-ELE-0001',
        name: 'Studio Headphones',
        category: 'Audio',
        quantity: 1,
        unitPriceCents: 12900,
        lineTotalCents: 12900,
        tags: ['Audio', 'Wireless']
      }
    ]
  };
}

export function buildViolationPayloads(): ViolationTestSpec[] {
  const base = buildValidSampleOrder();
  return [
    {
      name: 'missing-customer',
      description: 'Omits required embedded customer object',
      payload: (() => {
        const { customer: _removed, ...rest } = base;
        return rest;
      })()
    },
    {
      name: 'invalid-status-enum',
      description: 'Sets status to unsupported enum value "ARCHIVED"',
      payload: { ...base, orderNumber: `${base.orderNumber}-V2`, status: 'ARCHIVED' }
    },
    {
      name: 'negative-total-cents',
      description: 'Sets totalCents below minimum (-500)',
      payload: { ...base, orderNumber: `${base.orderNumber}-V3`, totalCents: -500 }
    },
    {
      name: 'empty-items-array',
      description: 'Violates minItems: 1 constraint on items[]',
      payload: { ...base, orderNumber: `${base.orderNumber}-V4`, items: [] }
    },
    {
      name: 'invalid-customer-email',
      description: 'Violates customer.email regex pattern',
      payload: {
        ...base,
        orderNumber: `${base.orderNumber}-V5`,
        customer: { ...base.customer, email: 'not-an-email' }
      }
    }
  ];
}
