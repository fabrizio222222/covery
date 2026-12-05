import { functionErrorCode } from '@covery/mobile-core';
import { ERROR_MESSAGES } from '@covery/shared';
import * as WebBrowser from 'expo-web-browser';
import { supabase } from './supabase';

/** Solo se abren links de pago de Mercado Pago (defensa ante una respuesta alterada). */
export function isMercadoPagoUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && /(^|\.)mercadopago\.com(\.ar)?$/.test(url.hostname);
  } catch {
    return false;
  }
}

/**
 * Pide el link de pago al servidor y lo abre en el navegador integrado.
 * Volver de Mercado Pago NO confirma nada: el pedido figura como pagado
 * recién cuando el webhook verificado lo marca en la base.
 * Devuelve un mensaje de error para mostrar, o null si se abrió el pago.
 */
export async function openMercadoPagoCheckout(orderId: string): Promise<string | null> {
  const { data, error } = await supabase.functions.invoke('mp-create-preference', { body: { orderId } });
  if (error) return ERROR_MESSAGES[await functionErrorCode(error)];
  const initPoint = (data as { data?: { initPoint?: unknown } } | null)?.data?.initPoint;
  if (!isMercadoPagoUrl(initPoint)) return ERROR_MESSAGES.PAYMENT_PROVIDER_ERROR;
  await WebBrowser.openBrowserAsync(initPoint);
  return null;
}
