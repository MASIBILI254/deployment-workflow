import axios from 'axios';

export const sendEmail = async (email, name, password) => {
  try {
    const response = await axios.post(process.env.URL, {
      sender: { name: 'Qatalyst', email: process.env.EMAIL_USER },
      to: [{ email: email }],
      subject: "Welcome to Qatalyst!",
      htmlContent: `
        <h3>Welcome ${name}</h3>
        <p>Your account has been created successfully.</p>
        <p><strong>Email:</strong> ${email}</p>
        <p><strong>Password:</strong> ${password}</p>
        <p>Please login and change your password immediately.</p>
      `
    }, {
      headers: {
        'api-key': process.env.API_KEY,
        'Content-Type': 'application/json'
      }
    });

    return response.data;
  } catch (error) {
    console.error('Error sending email:', error.response?.data || error.message);
    throw error;
  }
};