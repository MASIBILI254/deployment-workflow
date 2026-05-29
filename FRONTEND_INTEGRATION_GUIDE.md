# Frontend Integration Guide - Service Payments

## Overview
This guide shows how to integrate the service payment flow on your Flutter/React frontend.

## Complete Payment Flow Implementation

### 1. Service Selection Screen

```javascript
// Fetch and display services
async function loadServices() {
  try {
    const response = await fetch(
      `/services/get-services?organizationId=${orgId}`,
      {
        headers: { 'Authorization': `Bearer ${token}` }
      }
    );
    const services = await response.json();
    
    // Display services with pricing
    services.forEach(service => {
      console.log(`${service.name} - ₦${service.price}`);
      // Render in UI
    });
  } catch (error) {
    console.error('Failed to load services:', error);
  }
}
```

**Expected Response**:
```json
[
  {
    "id": "svc_001",
    "name": "Premium Consultation",
    "description": "Expert consultation service",
    "price": 5000,
    "currency": "NGN",
    "estimated_time": 30,
    "status": "active"
  }
]
```

### 2. Payment Preview (Optional but Recommended)

```javascript
// Show payment breakdown before processing
async function previewPayment(serviceId) {
  try {
    const response = await fetch(
      '/services/payment-preview',
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ serviceId })
      }
    );
    
    const preview = await response.json();
    
    // Display breakdown
    console.log(`Total: ₦${preview.paymentBreakdown.total}`);
    console.log(`Organization (60%): ₦${preview.paymentBreakdown.organizationAmount}`);
    console.log(`Qatalyst (40%): ₦${preview.paymentBreakdown.qatalystAmount}`);
    
    return preview;
  } catch (error) {
    console.error('Failed to preview payment:', error);
  }
}
```

**Expected Response**:
```json
{
  "service": {
    "id": "svc_001",
    "name": "Premium Consultation",
    "description": "Expert consultation service",
    "price": 5000,
    "currency": "NGN"
  },
  "paymentBreakdown": {
    "total": 5000,
    "organizationAmount": 3000,
    "organizationPercentage": 60,
    "qatalystAmount": 2000,
    "qatalystPercentage": 40
  }
}
```

### 3. Initialize Payment (Redirect to Flutterwave)

```javascript
// Start payment process
async function initiatePayment(serviceId, customerDetails) {
  try {
    const response = await fetch(
      '/services/pay-for-service',
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          serviceId,
          customerName: customerDetails.name,
          customerEmail: customerDetails.email,
          customerPhone: customerDetails.phone
        })
      }
    );
    
    const paymentData = await response.json();
    
    if (paymentData.success) {
      // Redirect to Flutterwave payment link
      window.location.href = paymentData.data.paymentLink;
    } else {
      console.error('Payment initialization failed:', paymentData.error);
    }
  } catch (error) {
    console.error('Failed to initialize payment:', error);
  }
}
```

**Expected Response**:
```json
{
  "success": true,
  "data": {
    "paymentLink": "https://checkout.flutterwave.com/pay/...",
    "txRef": "TX-abc123-1234567890",
    "flwRef": "FLW123456789",
    "service": {
      "id": "svc_001",
      "name": "Premium Consultation",
      "price": 5000
    },
    "paymentBreakdown": {
      "total": 5000,
      "organizationAmount": 3000,
      "qatalystAmount": 2000
    }
  }
}
```

### 4. Handle Flutterwave Callback

```javascript
// After user completes payment on Flutterwave
// This runs on your payment-callback page
function handlePaymentCallback() {
  // Get parameters from URL query string
  const urlParams = new URLSearchParams(window.location.search);
  const txRef = urlParams.get('tx_ref');
  const status = urlParams.get('status');
  
  if (status === 'successful') {
    // Confirm payment with backend
    confirmPayment(txRef);
  } else {
    console.log('Payment cancelled or failed');
    // Handle failed payment
  }
}

// Confirm payment with backend
async function confirmPayment(txRef) {
  try {
    // Extract flwRef from localStorage or session
    // (it's returned from pay-for-service)
    const flwRef = localStorage.getItem('flw_ref');
    const serviceId = localStorage.getItem('service_id');
    
    const response = await fetch(
      '/services/confirm-payment',
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          serviceId,
          txRef,
          flwRef,
          customerName: 'John Doe',
          customerEmail: 'john@example.com'
        })
      }
    );
    
    const result = await response.json();
    
    if (result.success) {
      console.log('Payment confirmed!');
      console.log('Organization received: ' + result.data.breakdown.organizationAmount);
      console.log('Qatalyst received: ' + result.data.breakdown.qatalystAmount);
      
      // Redirect to success page
      window.location.href = '/payment-success';
    } else {
      console.error('Payment confirmation failed:', result.error);
    }
  } catch (error) {
    console.error('Failed to confirm payment:', error);
  }
}
```

**Expected Response**:
```json
{
  "success": true,
  "data": {
    "message": "Payment recorded successfully",
    "service": "Premium Consultation",
    "amount": 5000,
    "transactions": {
      "master": { "id": "txn_xxx", "type": "SERVICE_PAYMENT", "amount": 5000 },
      "organizationShare": { "id": "txn_yyy", "type": "REVENUE_SHARE", "amount": 3000 },
      "qatalystShare": { "id": "txn_zzz", "type": "REVENUE_SHARE", "amount": 2000 }
    },
    "breakdown": {
      "total": 5000,
      "organizationAmount": "₦3,000.00",
      "organizationPercentage": 60,
      "qatalystAmount": "₦2,000.00",
      "qatalystPercentage": 40
    }
  }
}
```

### 5. View Payment History

```javascript
// Get organization's payment history
async function getPaymentHistory(filters = {}) {
  try {
    const queryParams = new URLSearchParams({
      startDate: filters.startDate || '',
      endDate: filters.endDate || '',
      limit: filters.limit || 50
    });
    
    const response = await fetch(
      `/services/payments/history?${queryParams}`,
      {
        headers: { 'Authorization': `Bearer ${token}` }
      }
    );
    
    const history = await response.json();
    
    console.log(`Total payments: ₦${history.total}`);
    console.log(`Transaction count: ${history.count}`);
    
    // Display payment list
    history.payments.forEach(payment => {
      console.log(`${payment.description} - ₦${payment.amount}`);
    });
    
    return history;
  } catch (error) {
    console.error('Failed to get payment history:', error);
  }
}
```

**Expected Response**:
```json
{
  "total": 25000,
  "count": 5,
  "payments": [
    {
      "id": "txn_001",
      "type": "SERVICE_PAYMENT",
      "amount": 5000,
      "status": "COMPLETED",
      "reference": "TX-abc123-1234567890",
      "description": "Service payment for: Premium Consultation",
      "created_at": "2024-05-20T10:30:00Z"
    }
  ]
}
```

## React Component Example

```jsx
import React, { useState, useEffect } from 'react';
import axios from 'axios';

const ServicePaymentComponent = () => {
  const [services, setServices] = useState([]);
  const [selectedService, setSelectedService] = useState(null);
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  
  const token = localStorage.getItem('token');
  const orgId = localStorage.getItem('organizationId');

  useEffect(() => {
    loadServices();
  }, []);

  const loadServices = async () => {
    try {
      setLoading(true);
      const response = await axios.get(
        `/services/get-services?organizationId=${orgId}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setServices(response.data);
    } catch (err) {
      setError('Failed to load services');
    } finally {
      setLoading(false);
    }
  };

  const handlePreviewPayment = async (serviceId) => {
    try {
      const response = await axios.post(
        '/services/payment-preview',
        { serviceId },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setPreview(response.data);
      setSelectedService(response.data.service);
    } catch (err) {
      setError('Failed to preview payment');
    }
  };

  const handlePayment = async () => {
    try {
      setLoading(true);
      
      // Store service and ref info for callback
      localStorage.setItem('service_id', selectedService.id);
      
      const response = await axios.post(
        '/services/pay-for-service',
        {
          serviceId: selectedService.id,
          customerName: 'Current User',
          customerEmail: 'user@example.com',
          customerPhone: '2348012345678'
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      // Store flw_ref for callback confirmation
      localStorage.setItem('flw_ref', response.data.data.flwRef);
      
      // Redirect to Flutterwave
      window.location.href = response.data.data.paymentLink;
    } catch (err) {
      setError('Failed to initialize payment');
      setLoading(false);
    }
  };

  return (
    <div className="service-payment-container">
      <h2>Select a Service</h2>
      
      {error && <div className="error-message">{error}</div>}
      
      {loading ? (
        <div>Loading...</div>
      ) : (
        <>
          <div className="services-list">
            {services.map(service => (
              <div key={service.id} className="service-card">
                <h3>{service.name}</h3>
                <p>{service.description}</p>
                <p className="price">₦{service.price.toLocaleString()}</p>
                <button onClick={() => handlePreviewPayment(service.id)}>
                  View Payment Breakdown
                </button>
              </div>
            ))}
          </div>

          {preview && (
            <div className="payment-preview">
              <h3>Payment Breakdown</h3>
              <div className="breakdown-item">
                <span>Total Amount:</span>
                <span>₦{preview.paymentBreakdown.total.toLocaleString()}</span>
              </div>
              <div className="breakdown-item highlight-org">
                <span>Organization (60%):</span>
                <span>₦{preview.paymentBreakdown.organizationAmount.toLocaleString()}</span>
              </div>
              <div className="breakdown-item highlight-qatalyst">
                <span>Qatalyst Platform (40%):</span>
                <span>₦{preview.paymentBreakdown.qatalystAmount.toLocaleString()}</span>
              </div>
              
              <button 
                onClick={handlePayment}
                disabled={loading}
                className="payment-button"
              >
                {loading ? 'Processing...' : 'Proceed to Payment'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default ServicePaymentComponent;
```

## Flutter Implementation Example

```dart
// Flutter implementation for mobile app
Future<void> initiateServicePayment(String serviceId) async {
  try {
    // 1. Preview payment
    final previewResponse = await http.post(
      Uri.parse('${ApiEndpoint.baseUrl}/services/payment-preview'),
      headers: {
        'Authorization': 'Bearer ${token}',
        'Content-Type': 'application/json',
      },
      body: jsonEncode({'serviceId': serviceId}),
    );

    if (previewResponse.statusCode == 200) {
      final preview = jsonDecode(previewResponse.body);
      
      // Show payment confirmation dialog
      showDialog(
        context: context,
        builder: (context) => AlertDialog(
          title: Text('Payment Breakdown'),
          content: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Total: ₦${preview['paymentBreakdown']['total']}'),
              Text('Organization (60%): ₦${preview['paymentBreakdown']['organizationAmount']}'),
              Text('Qatalyst (40%): ₦${preview['paymentBreakdown']['qatalystAmount']}'),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context),
              child: Text('Cancel'),
            ),
            TextButton(
              onPressed: () {
                Navigator.pop(context);
                processPayment(serviceId);
              },
              child: Text('Pay Now'),
            ),
          ],
        ),
      );
    }
  } catch (error) {
    print('Error: $error');
  }
}

Future<void> processPayment(String serviceId) async {
  try {
    // 2. Initialize payment
    final paymentResponse = await http.post(
      Uri.parse('${ApiEndpoint.baseUrl}/services/pay-for-service'),
      headers: {
        'Authorization': 'Bearer ${token}',
        'Content-Type': 'application/json',
      },
      body: jsonEncode({
        'serviceId': serviceId,
        'customerName': 'User Name',
        'customerEmail': 'user@example.com',
        'customerPhone': '2348012345678',
      }),
    );

    if (paymentResponse.statusCode == 200) {
      final paymentData = jsonDecode(paymentResponse.body);
      final paymentLink = paymentData['data']['paymentLink'];
      
      // Store ref for callback
      await SharedPreferences.getInstance()
        ..setString('flw_ref', paymentData['data']['flwRef'])
        ..setString('service_id', serviceId);
      
      // Open Flutterwave payment in WebView
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (context) => FlutterwavePaymentScreen(
            paymentLink: paymentLink,
            onPaymentComplete: (txRef) => confirmPayment(serviceId, txRef),
          ),
        ),
      );
    }
  } catch (error) {
    print('Error: $error');
  }
}

Future<void> confirmPayment(String serviceId, String txRef) async {
  try {
    final prefs = await SharedPreferences.getInstance();
    final flwRef = prefs.getString('flw_ref');
    
    // 3. Confirm payment
    final confirmResponse = await http.post(
      Uri.parse('${ApiEndpoint.baseUrl}/services/confirm-payment'),
      headers: {
        'Authorization': 'Bearer ${token}',
        'Content-Type': 'application/json',
      },
      body: jsonEncode({
        'serviceId': serviceId,
        'txRef': txRef,
        'flwRef': flwRef,
        'customerName': 'User Name',
        'customerEmail': 'user@example.com',
      }),
    );

    if (confirmResponse.statusCode == 200) {
      final result = jsonDecode(confirmResponse.body);
      
      // Show success
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Payment successful! ${result['data']['breakdown']['organizationAmount']} sent to organization'),
        ),
      );
      
      Navigator.popUntil(context, ModalRoute.withName('/'));
    }
  } catch (error) {
    print('Error: $error');
  }
}
```

## Error Handling

```javascript
// Handle common errors
async function handlePaymentError(error) {
  if (error.response?.status === 400) {
    // Service validation errors
    if (error.response?.data?.error?.includes('no price')) {
      alert('Service does not have a price set');
    }
  } else if (error.response?.status === 403) {
    alert('Unauthorized. Service not found in your organization.');
  } else if (error.response?.status === 500) {
    alert('Server error. Please try again later.');
  } else {
    alert('Payment failed. Please try again.');
  }
}
```

## Testing with Dummy Data

```javascript
// Test payment flow locally
const testPaymentFlow = async () => {
  // 1. Mock service selection
  const testService = {
    id: 'svc_test_001',
    name: 'Test Service',
    price: 5000,
    currency: 'NGN'
  };

  // 2. Preview
  console.log('Total: ₦5000');
  console.log('Organization: ₦3000 (60%)');
  console.log('Qatalyst: ₦2000 (40%)');

  // 3. Test amounts
  const total = 5000;
  const orgShare = (total * 60) / 100; // 3000
  const qatalystShare = (total * 40) / 100; // 2000
  
  console.log(`Split correct: ${orgShare === 3000 && qatalystShare === 2000}`);
};

testPaymentFlow();
```

## UI Styling Tips

```css
.payment-breakdown {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  padding: 20px;
  border-radius: 10px;
  color: white;
}

.breakdown-item {
  display: flex;
  justify-content: space-between;
  padding: 10px 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.3);
}

.breakdown-item.highlight-org {
  color: #4ade80; /* Green for organization */
  font-weight: bold;
}

.breakdown-item.highlight-qatalyst {
  color: #fbbf24; /* Yellow for Qatalyst */
  font-weight: bold;
}

.payment-button {
  background: #4ade80;
  color: white;
  padding: 12px 24px;
  border: none;
  border-radius: 5px;
  font-size: 16px;
  cursor: pointer;
  margin-top: 20px;
  width: 100%;
}

.payment-button:hover {
  background: #22c55e;
}

.payment-button:disabled {
  background: #9ca3af;
  cursor: not-allowed;
}
```

---

**Need Help?** Check SERVICE_PAYMENT_IMPLEMENTATION.md for backend details.
