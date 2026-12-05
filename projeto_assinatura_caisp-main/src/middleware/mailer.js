const nodemailer = require("nodemailer");

const sendSignedDocumentEmail = async ({
  toEmail,
  toName,
  documentName,
  pdfBuffer,
  fileName = "documento_assinado.pdf",
}) => {
  const dataAtual = new Date();
  const dataFormatada = dataAtual.toLocaleDateString('pt-BR')

  try {
    console.log('[mailer] Iniciando envio para:', toEmail);
    console.log('[mailer] SMTP config:', {
      host: process.env.MAIL_HOST,
      port: process.env.MAIL_PORT,
      user: process.env.MAIL_USER,
      pass: process.env.MAIL_PASS ? `${process.env.MAIL_PASS.length} chars` : 'VAZIA',
    });

    const transporter = nodemailer.createTransport({
      host: process.env.MAIL_HOST,
      port: Number(process.env.MAIL_PORT),
      secure: false,
      auth: {
        user: process.env.MAIL_USER,
        pass: process.env.MAIL_PASS,
      },
      tls: {
        rejectUnauthorized: false,
      },
    });

    await transporter.verify();
    console.log('[mailer] Conexão SMTP OK');

    const mailOptions = {
      from: '"CAISP Cooperativa" <contato@caisp.com.br>',
      to: toEmail,
      subject: `Documento Assinado: ${documentName} — CAISP`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 640px; margin: 0 auto; background-color: #ffffff; border: 1px solid #dde8d0; border-radius: 6px; overflow: hidden;">

          <!-- Cabeçalho verde -->
          <div style="background-color: #2e7d32; padding: 28px 30px; text-align: center;">
            <img
              src="http://caisp.com.br/wp-content/uploads/2021/01/logo-caisp-3.png"
              alt="CAISP"
              style="height: 60px; width: auto;"
            />
            <p style="color: #a5d6a7; font-size: 12px; margin: 10px 0 0; letter-spacing: 2px; text-transform: uppercase;">
              Cooperativa Agropecuária de Ibiúna
            </p>
          </div>

          <!-- Faixa slogan -->
          <div style="background-color: #f1f8e9; padding: 10px 30px; text-align: center; border-bottom: 1px solid #dde8d0;">
            <p style="margin: 0; color: #558b2f; font-size: 13px; font-style: italic; letter-spacing: 1px;">
              🌱 Cultivando Vidas
            </p>
          </div>

          <!-- Corpo -->
          <div style="padding: 36px 40px; color: #333;">
            <p style="font-size: 16px; margin-top: 0;">Olá, <strong>${toName}</strong>!</p>

            <p style="font-size: 15px; line-height: 1.7; color: #444;">
              Segue em anexo o documento abaixo, devidamente assinado pela <strong>${toName} na data de ${dataFormatada}</strong>:
            </p>

            <!-- Destaque do documento -->
            <div style="background-color: #f1f8e9; border-left: 4px solid #2e7d32; padding: 16px 20px; margin: 24px 0; border-radius: 4px;">
              <p style="margin: 0; font-size: 12px; color: #888; text-transform: uppercase; letter-spacing: 1px;">Documento</p>
              <p style="margin: 6px 0 0; font-size: 17px; font-weight: bold; color: #2e7d32;">${documentName}</p>
            </div>

            <p style="font-size: 15px; line-height: 1.7; color: #444;">
              O arquivo PDF encontra-se em anexo. Recomendamos que salve uma cópia em local seguro.
            </p>

            <p style="font-size: 15px; line-height: 1.7; color: #444;">
              Em caso de dúvidas, entre em contato conosco:
            </p>

            <!-- Contato -->
            <div style="background-color: #f9f9f9; border: 1px solid #eee; border-radius: 4px; padding: 14px 20px; font-size: 14px; color: #555; margin-bottom: 24px;">
              📧 <a href="mailto:contato@caisp.com.br" style="color: #2e7d32;">contato@caisp.com.br</a><br>
              📞 (15) 3248-9400<br>
              📍 Rod. Julio Dal Fabbro, 290 — Rio de Una, Ibiúna/SP
            </div>

            <p style="font-size: 15px; margin-bottom: 0;">
              Atenciosamente,<br>
              <strong style="color: #2e7d32;">CAISP — Cooperativa Agropecuária de Ibiúna</strong>
            </p>
          </div>

          <!-- Rodapé -->
          <div style="background-color: #2e7d32; padding: 16px 30px; text-align: center;">
            <p style="color: #a5d6a7; font-size: 11px; margin: 0;">
              &copy; ${new Date().getFullYear()} CAISP — Todos os direitos reservados.<br>
              <span style="font-size: 10px;">Rod. Julio Dal Fabbro, 290 — Ibiúna/SP | caisp.com.br</span>
            </p>
          </div>

        </div>
      `,
      attachments: [
        {
          filename: fileName,
          content: pdfBuffer,
          contentType: "application/pdf",
        },
      ],
    };

    await transporter.sendMail(mailOptions);
    console.log('[mailer] ✓ Enviado para:', toEmail);
  } catch (error) {
    console.error('[mailer] ERRO:', error.message);
  }
};

module.exports = sendSignedDocumentEmail;