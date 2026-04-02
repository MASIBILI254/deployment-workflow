import { transporter } from "../config/mailer.js";

export const sendEmail = async (email,name,password) => {
    await transporter.sendMail({
         from: `"Qatalyst" <${process.env.EMAIL_USER}>`,
        to: email, 
        subject: "Welcome to Qatalyst!",
         html: `
      <h3>Welcome ${name}</h3>
      <p>Your account has been created successfully.</p>
      <p><strong>Email:</strong> ${email}</p>
      <p><strong>Password:</strong> ${password}</p>
      <p>Please login and change your password immediately.</p>
    `,
    });
};