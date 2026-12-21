import qz from 'qz-tray';
import { call } from '../frappe/client';
import type { FrappeResponse } from '../frappe/client';
import { parseFrappeError } from '../frappe/errors';

const PRINT_API = 'trevo.trevo.api.trevo_print';

/**
 * QZ Tray asks for a certificate and for a signature on every request.
 * Both come from the server. The private key stays in the site config on the server
 * and never reaches the browser: the POS only sends the text to sign and gets the signature back.
 */
function setupQzSecurity(): void {
  qz.security.setCertificatePromise((resolve: (data: string) => void, reject: (err?: string) => void) => {
    call
      .post<FrappeResponse<string | null>>(`${PRINT_API}.qz_certificate`)
      .then((res) => {
        if (res?.message) resolve(res.message);
        else reject('QZ printing is not set up on the server: the QZ certificate (qz_cert) is missing in the site config.');
      })
      .catch((err) => reject('Could not get the QZ certificate from the server: ' + parseFrappeError(err)));
  });

  qz.security.setSignatureAlgorithm('SHA512');
  qz.security.setSignaturePromise((toSign: string) => (resolve: (sig: string) => void, reject: (err?: string) => void) => {
    call
      .post<FrappeResponse<string | null>>(`${PRINT_API}.signature_promise`, { toSign })
      .then((res) => {
        if (res?.message) resolve(res.message);
        else reject('The server did not return a signature for QZ printing.');
      })
      .catch((err) => reject('The server could not sign the print job: ' + parseFrappeError(err)));
  });
}

export async function loadQzPrinter(host: string): Promise<void> {
  setupQzSecurity();
  if (!qz.websocket.isActive()) {
    await qz.websocket.connect({ host, usingSecure: false });
  }
}

export function disconnectQzPrinter(): void {
  if (qz.websocket.isActive()) qz.websocket.disconnect();
}

export async function printWithQz(host: string, htmlToPrint: string): Promise<void> {
  // The signature promise must be set before the first print, also when QZ is already connected.
  setupQzSecurity();

  const printing = async () => {
    const printer = await qz.printers.getDefault();
    const data = [{
      type: 'pixel' as const,
      format: 'html' as const,
      flavor: 'plain' as const,
      data: htmlToPrint,
    }];
    const config = qz.configs.create(printer);
    await qz.print(config, data);
  };

  if (qz.websocket.isActive()) {
    await printing();
  } else {
    await loadQzPrinter(host);
    await printing();
  }
}
