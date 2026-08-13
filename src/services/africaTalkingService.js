import AfricasTalking from 'africastalking';

const africasTalking = AfricasTalking({
    username: process.env.AT_USERNAME,
    apiKey: process.env.AT_API_KEY
});

const sms = africasTalking.SMS;

export const sendSMS = async ({ to, message }) => {
    try {
        if (!to) {
            throw new Error('Recipient phone number is required');
        }

        if (!message) {
            throw new Error('SMS message is required');
        }

        const response = await sms.send({
            to: [to],
            message,
            from: process.env.AT_SENDER_ID
        });

        console.log('Africa\'s Talking SMS response:', response);

        return {
            success: true,
            data: response
        };

    } catch (error) {
        console.error('Africa\'s Talking SMS error:', error);

        return {
            success: false,
            error: error.message
        };
    }
};