# Service Payment Implementation Guide

## Overview
This document explains the implementation of service payment processing with a 60% organization / 40% Qatalyst revenue split.

## Key Components Added

### 1. Database Schema Updates
**File**: `scripts/add_service_pricing.sql`

Added the following columns to the `services` table:
- `price` (DECIMAL): Service price amount
- `currency` (VARCHAR): Currency code (default: NGN)
- `branch_id` (VARCHAR): Foreign key linking services to branches

### 2. Financial Service Functions
**File**: `src/services/financialService.js`

#### New Functions:

**`calculateServicePaymentSplit(amount)`**
- Calculates 60/40 split for service payments
- Returns breakdown: organizationAmount (60%) and qatalystAmount (40%)
- Different from subscription split which is 70/30

**`recordServicePayment(paymentData)`**
- Records service payment and creates three transactions:
  1. **Master Transaction**: Full payment amount (type: SERVICE_PAYMENT)
  2. **Organization Share**: 60% of amount (type: REVENUE_SHARE)
  3. **Qatalyst Share**: 40% of amount (type: REVENUE_SHARE)
- Each transaction is linked via metadata for tracking

**`getServicePaymentHistory(organizationId, filters)`**
- Retrieves service payment history for an organization
- Supports filtering by status, date range, and limit

### 3. Service Routes Updates
**File**: `src/routes/services.js`

#### Updated Endpoints:

**POST `/add-service`**
- Now accepts `price` field in request body
- Price is stored in NGN by default
- Returns pricing information in response

**PUT `/:id`**
- Now supports updating `price` field
- Allows price modifications for existing services

#### New Endpoints:

**GET `/payments/history`**
- **Auth**: Requires `org_admin` or `super_admin` role
- Returns service payment history for authenticated organization
- Supports query filters: `startDate`, `endDate`, `limit`

**POST `/payment-preview`**
- **Auth**: Required
- **Request Body**: `{ serviceId }`
- **Purpose**: Preview payment breakdown before processing
- **Returns**:
  - Service details (name, description, price)
  - Payment breakdown with 60/40 split

**POST `/pay-for-service`**
- **Auth**: Required
- **Request Body**: 
  ```json
  {
    "serviceId": "svc_xxx",
    "customerName": "John Doe",
    "customerEmail": "john@example.com",
    "customerPhone": "234801234567"
  }
  ```
- **Purpose**: Initiate Flutterwave payment for service
- **Returns**: Payment link to redirect user to Flutterwave

**POST `/confirm-payment`**
- **Auth**: Required
- **Request Body**:
  ```json
  {
    "serviceId": "svc_xxx",
    "txRef": "TX-xxx-timestamp",
    "flwRef": "FLW123456789",
    "customerName": "John Doe",
    "customerEmail": "john@example.com"
  }
  ```
- **Purpose**: Verify and record payment after Flutterwave callback
- **Returns**: Transaction records with split breakdown

## Payment Flow

### Step 1: Get Services
```
GET /services/get-services?organizationId=org_xxx
```
Returns list of services with pricing information.

### Step 2: Preview Payment (Optional)
```
POST /services/payment-preview
{
  "serviceId": "svc_xxx"
}
```
Shows payment breakdown:
- Total: ₦5,000
- Organization (60%): ₦3,000
- Qatalyst (40%): ₦2,000

### Step 3: Initialize Payment
```
POST /services/pay-for-service
{
  "serviceId": "svc_xxx",
  "customerName": "John Doe",
  "customerEmail": "john@example.com",
  "customerPhone": "234801234567"
}
```
Returns Flutterwave payment link.

### Step 4: Process Payment
User is redirected to Flutterwave to complete payment.

### Step 5: Confirm Payment
```
POST /services/confirm-payment
{
  "serviceId": "svc_xxx",
  "txRef": "TX-xxx-timestamp",
  "flwRef": "FLW123456789",
  "customerName": "John Doe",
  "customerEmail": "john@example.com"
}
```
Records payment and creates split transactions.

## Transaction Structure

When a service payment is completed, three transactions are created:

### Transaction 1: Master Transaction
```json
{
  "id": "txn_xxx",
  "type": "SERVICE_PAYMENT",
  "amount": 5000,
  "status": "COMPLETED",
  "reference": "TX-xxx-timestamp",
  "description": "Service payment for: Service Name",
  "metadata": {
    "serviceId": "svc_xxx",
    "serviceName": "Service Name",
    "splitAmount": {
      "organization": 3000,
      "qatalyst": 2000
    }
  }
}
```

### Transaction 2: Organization Share (60%)
```json
{
  "id": "txn_yyy",
  "type": "REVENUE_SHARE",
  "amount": 3000,
  "status": "COMPLETED",
  "reference": "TX-xxx-timestamp-ORG-SHARE",
  "description": "60% Revenue share from service: Service Name",
  "metadata": {
    "parentTransactionId": "txn_xxx",
    "sharePercentage": 60
  }
}
```

### Transaction 3: Qatalyst Share (40%)
```json
{
  "id": "txn_zzz",
  "type": "REVENUE_SHARE",
  "amount": 2000,
  "status": "COMPLETED",
  "reference": "TX-xxx-timestamp-QATALYST-SHARE",
  "description": "40% Revenue share (Qatalyst platform) from service: Service Name",
  "metadata": {
    "parentTransactionId": "txn_xxx",
    "sharePercentage": 40,
    "recipientType": "PLATFORM"
  }
}
```

## Revenue Tracking

### For Organizations
**Endpoint**: `GET /api/transactions/organization/revenue`
- Shows only REVENUE_SHARE transactions with 60% amount
- Represents organization's earnings

### For Qatalyst (Super Admin)
**Endpoint**: `GET /api/transactions/platform/revenue`
- Shows all REVENUE_SHARE transactions with 40% amount
- Represents platform earnings

### Service Payment History
**Endpoint**: `GET /services/payments/history`
- Shows all service payments for organization
- Includes total amount and transaction count

## Frontend Implementation Example

### Frontend Flow:
```javascript
// Step 1: Fetch services
const services = await fetch('/services/get-services?organizationId=org_xxx')
  .then(r => r.json());

// Step 2: Preview payment split
const preview = await fetch('/services/payment-preview', {
  method: 'POST',
  body: JSON.stringify({ serviceId: 'svc_xxx' })
}).then(r => r.json());

// Display: Total ₦5,000 | Organization ₦3,000 | Qatalyst ₦2,000

// Step 3: Initiate payment
const payment = await fetch('/services/pay-for-service', {
  method: 'POST',
  body: JSON.stringify({
    serviceId: 'svc_xxx',
    customerName: 'John Doe',
    customerEmail: 'john@example.com'
  })
}).then(r => r.json());

// Redirect to Flutterwave
window.location.href = payment.data.paymentLink;

// Step 4: After Flutterwave redirects back
const confirmation = await fetch('/services/confirm-payment', {
  method: 'POST',
  body: JSON.stringify({
    serviceId: 'svc_xxx',
    txRef: params.txRef,
    flwRef: params.flwRef
  })
}).then(r => r.json());

// Display success with breakdown
```

## Setup Instructions

1. **Run Database Migration**:
   ```bash
   # Connect to your Supabase database and run:
   # scripts/add_service_pricing.sql
   ```

2. **Update Service Creation**:
   - When creating services via UI, include `price` field
   - Price is required for payments to work

3. **Configure Flutterwave**:
   - Ensure Flutterwave API keys are set in `.env`
   - Test in sandbox mode first

4. **Test Payment Flow**:
   ```bash
   # Test with cURL:
   
   # 1. Get services
   curl -H "Authorization: Bearer token" \
     "http://localhost:3000/services/get-services?organizationId=org_xxx"
   
   # 2. Preview payment
   curl -X POST -H "Authorization: Bearer token" \
     -H "Content-Type: application/json" \
     -d '{"serviceId":"svc_xxx"}' \
     http://localhost:3000/services/payment-preview
   
   # 3. Initiate payment
   curl -X POST -H "Authorization: Bearer token" \
     -H "Content-Type: application/json" \
     -d '{
       "serviceId":"svc_xxx",
       "customerName":"Test User",
       "customerEmail":"test@example.com"
     }' \
     http://localhost:3000/services/pay-for-service
   
   # 4. Confirm payment (after Flutterwave)
   curl -X POST -H "Authorization: Bearer token" \
     -H "Content-Type: application/json" \
     -d '{
       "serviceId":"svc_xxx",
       "txRef":"TX-xxx",
       "flwRef":"FLW123"
     }' \
     http://localhost:3000/services/confirm-payment
   ```

## Revenue Split Comparison

### Subscription Payments (Billing):
- Organization: 70%
- Qatalyst: 30%

### Service Payments (New):
- Organization: 60%
- Qatalyst: 40%

Different splits allow different monetization models for subscriptions vs. pay-per-service.

## Error Handling

Common error scenarios:

1. **Service not found**: 404 - Check serviceId
2. **Service has no price**: 400 - Must set price before payment
3. **Payment initialization failed**: 500 - Check Flutterwave API keys
4. **Unauthorized organization**: 403 - Service doesn't belong to user's org

## Notes

- All amounts are in NGN (Nigerian Naira)
- Prices are stored as DECIMAL(15, 2) for precision
- Transactions are immutable once recorded
- All transactions include audit trail via metadata
- Payment processing is asynchronous via Flutterwave webhooks
