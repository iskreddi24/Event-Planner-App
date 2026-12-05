import React, { useState } from 'react';
import axiosClient from '../../utils/axiosClient';
import "../../styles/bookingStyles.css";

export default function MockPaymentForm({ bookingId, amount, onSuccess }) {
    const [loading, setLoading] = useState(false);
    const [mockError, setMockError] = useState(null);

    const handleMockSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);
        setMockError(null);

        try {
            const intentRes = await axiosClient.post('/payment/create-payment-intent', {
                bookingId,
                paymentMethod: 'card',
            });
            const settleRes = await axiosClient.post('/payment/verify-and-settle', {
                paymentIntentId: intentRes.data.paymentIntentId,
                simulateOutcome: 'succeeded',
            });
            onSuccess({
                id: intentRes.data.paymentIntentId,
                status: 'succeeded',
                invoice: settleRes.data.invoice,
                booking: settleRes.data.booking,
            });
        } catch (err) {
            console.error("Payment Confirmation Error:", err);
            setMockError(err.response?.data?.message || 'Payment verification failed on server.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <form onSubmit={handleMockSubmit} className="checkout-form mock-form">
            <div className="payment-amount">Total Amount: <span>₹{amount?.toLocaleString('en-IN')}</span></div>

            {mockError && <div className="payment-error error-message">{mockError}</div>}

            <button
                type="submit"
                disabled={loading}
                className="payment-button mock-button"
            >
                {loading ? 'Confirming Booking...' : `Confirm Mock Payment of ₹${amount?.toLocaleString('en-IN')}`}
            </button>
            <p className="mock-warning">Note: This button simulates success and sends the booking to the Owner Dashboard.</p>
        </form>
    );
}
