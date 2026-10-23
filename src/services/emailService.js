import axios from 'axios';

export const sendEmail = async (email, name, password, type = 'welcome', extras = {}) => {
  try {
    let subject, htmlContent;

    switch (type) {
      case 'password_reset':
        subject = "Reset Your Password - Qatalyst";
        htmlContent = `
          <h3>Password Reset Request</h3>
          <p>Hello ${name},</p>
          <p>We received a request to reset your password. Click the link below to create a new password:</p>
          <p><a href="${extras.resetLink}" style="background-color: #4F46E5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; display: inline-block;">Reset Password</a></p>
          <p>Or copy and paste this link in your browser:</p>
          <p>${extras.resetLink}</p>
          <p>This link will expire in 1 hour.</p>
          <p>If you didn't request a password reset, please ignore this email.</p>
          <p>Best regards,<br>The Qatalyst Team</p>
        `;
        break;
      case 'otp':
        subject = "Your OTP for Qatalyst";
        htmlContent = `
          <h3>One-Time Password (OTP)</h3>
          <p>Hello ${name},</p>
          <p>Your OTP for Qatalyst is: <strong>${extras.otp}</strong></p>
          <p>This OTP is valid for 10 minutes. Please do not share it with anyone.</p>
          <p>Best regards,<br>The Qatalyst Team</p>
        `;
        break;
      default:
        subject = "Welcome to Qatalyst!";
        htmlContent = `
          <h3>Welcome ${name}</h3>
          <p>Your account has been created successfully.</p>
          <p><strong>Email:</strong> ${email}</p>
          <p><strong>Password:</strong> ${password}</p>
          <p><a href="${extras.loginLink}" style="background-color: #4F46E5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; display: inline-block;">Login</a></p>
          <p>Or copy and paste this link in your browser:</p>
          <p>${extras.loginLink}</p>
          <p>Please login and change your password immediately.</p>
        `;
    }

    const response = await axios.post(process.env.URL, {
      sender: { name: 'Qatalyst', email: process.env.EMAIL_USER },
      to: [{ email: email }],
      subject: subject,
      htmlContent: htmlContent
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

