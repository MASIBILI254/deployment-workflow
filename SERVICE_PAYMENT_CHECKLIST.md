# Service Payment Implementation Checklist

## Pre-Implementation
- [ ] Backup current database
- [ ] Review SERVICE_PAYMENT_IMPLEMENTATION.md
- [ ] Ensure Flutterwave API keys are configured in .env

## Database Setup
- [ ] Execute migration: `scripts/add_service_pricing.sql`
- [ ] Verify new columns added to services table:
  - [ ] `price` (DECIMAL)
  - [ ] `currency` (VARCHAR)
  - [ ] `branch_id` (VARCHAR with FK)

## Backend Code Implementation
- [ ] Updated `src/services/financialService.js` with:
  - [ ] `calculateServicePaymentSplit()` function
  - [ ] `recordServicePayment()` function
  - [ ] `getServicePaymentHistory()` function
  - [ ] Export new functions in default export

- [ ] Updated `src/routes/services.js` with:
  - [ ] Import statements for payment services
  - [ ] Import `getServiceById` from database utils
  - [ ] Updated `/add-service` POST endpoint (accepts price)
  - [ ] Updated `/:id` PUT endpoint (supports price updates)
  - [ ] New `GET /payments/history` endpoint
  - [ ] New `POST /payment-preview` endpoint
  - [ ] New `POST /pay-for-service` endpoint
  - [ ] New `POST /confirm-payment` endpoint

## Verification Steps

### 1. Database Check
```sql
-- Verify columns exist in services table
SELECT column_name, data_type 
FROM information_schema.columns 
WHERE table_name = 'services';
```
Should show: `price`, `currency`, `branch_id`

### 2. Test Service Creation with Price
```bash
curl -X POST http://localhost:3000/services/add-service \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Premium Consultation",
    "description": "Expert consultation service",
    "category": "consultation",
    "branchId": "branch_xxx",
    "estimatedTime": 30,
    "price": 5000
  }'
```
Response should include pricing information.

### 3. Test Payment Preview
```bash
curl -X POST http://localhost:3000/services/payment-preview \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"serviceId": "svc_xxx"}'
```
Should show 60/40 split breakdown.

### 4. Test Payment Initialization
```bash
curl -X POST http://localhost:3000/services/pay-for-service \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "serviceId": "svc_xxx",
    "customerName": "Test User",
    "customerEmail": "test@example.com",
    "customerPhone": "234801234567"
  }'
```
Should return Flutterwave payment link.

### 5. Test Payment History
```bash
curl http://localhost:3000/services/payments/history \
  -H "Authorization: Bearer YOUR_TOKEN"
```
Returns payment history for organization.

## Frontend Requirements

### Components to Create
1. **Service Selection Component**
   - Display services with pricing
   - Show organization and Qatalyst share preview

2. **Payment Preview Component**
   - Show 60% organization amount
   - Show 40% Qatalyst amount
   - "Proceed to Payment" button

3. **Flutterwave Payment Component**
   - Redirect to payment link from backend
   - Handle callback with txRef and flwRef

4. **Payment Confirmation Component**
   - Show transaction records
   - Display split breakdown with formatting
   - Success/failure messaging

## API Endpoints Summary

| Method | Endpoint | Auth | Purpose |
|--------|----------|------|---------|
| POST | `/services/add-service` | org_admin | Create service with price |
| PUT | `/services/:id` | super_admin, org_admin | Update service including price |
| GET | `/services/payments/history` | org_admin, super_admin | View payment history |
| POST | `/services/payment-preview` | authenticated | Preview payment split |
| POST | `/services/pay-for-service` | authenticated | Initialize payment |
| POST | `/services/confirm-payment` | authenticated | Record payment and split |

## Environment Variables Required

Ensure these are in your `.env`:
```
FLUTTERWAVE_PUBLIC_KEY=pk_test_xxx
FLUTTERWAVE_SECRET_KEY=sk_test_xxx
FRONTEND_URL=http://localhost:5173
```

## Transaction Types Reference

| Type | Purpose | Amount |
|------|---------|--------|
| SERVICE_PAYMENT | Full service payment | 100% |
| REVENUE_SHARE | Organization share | 60% |
| REVENUE_SHARE | Qatalyst share | 40% |

## Testing Scenarios

### Scenario 1: Successful Payment
1. Create service with price: ₦5,000
2. User initiates payment
3. Completes Flutterwave transaction
4. Verify 3 transactions created:
   - Master: ₦5,000
   - Organization: ₦3,000
   - Qatalyst: ₦2,000

### Scenario 2: Service Without Price
1. Create service without price
2. Attempt to pay
3. Should return 400 error

### Scenario 3: Unauthorized Access
1. User from Organization A attempts to pay for service from Organization B
2. Should return 403 Unauthorized

## Common Issues & Solutions

| Issue | Solution |
|-------|----------|
| Service not found | Verify serviceId exists and belongs to organization |
| Payment link not generating | Check Flutterwave API keys and network connectivity |
| Split calculation incorrect | Verify `calculateServicePaymentSplit()` using 60/40 |
| Transaction not recorded | Check database connection and transaction status |
| 403 Unauthorized | Verify user has correct org_id and authorization role |

## Performance Considerations

- Transactions are created synchronously
- For high volume, consider batch recording
- Webhook handler should be idempotent
- Add indexes on frequently queried fields (already done)

## Security Checklist

- [ ] All payment endpoints require authentication
- [ ] Authorization checks verify organization ownership
- [ ] Payment amounts validated before processing
- [ ] Webhook verification implemented (check webhookHandler.js)
- [ ] API keys stored securely in .env
- [ ] No payment data logged in plaintext

## Post-Implementation

- [ ] Update frontend to use new endpoints
- [ ] Set prices for all existing services
- [ ] Test complete payment flow end-to-end
- [ ] Monitor transaction records for accuracy
- [ ] Verify revenue dashboard shows correct splits
- [ ] Document API for frontend team
- [ ] Create user documentation

## Rollback Plan

If issues occur:
1. Stop accepting new payments
2. Revert database changes using backup
3. Review error logs in `recordServicePayment`
4. Fix and re-deploy
5. Migrate data if needed

## Support & Debugging

Enable verbose logging:
```javascript
// In environment setup
process.env.DEBUG_PAYMENTS = true;
```

Check these logs:
- `financialService.js` for transaction recording errors
- `paymentService.js` for Flutterwave errors
- Database transaction records for split verification

---

**Implementation Status**: Ready for deployment
**Last Updated**: Today
**Version**: 1.0
