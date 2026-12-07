/**
 * The CRM is published under https://opcionesdesalud.com.ar/crm (Next.js `basePath`).
 * next/link, the router, redirect() and server actions add it automatically; raw <a>, <form action>,
 * fetch(), Location headers and next/image src need `withBase()`.
 */
export const BASE_PATH = "/crm";

export function withBase(path: string): string {
  return `${BASE_PATH}${path.startsWith("/") ? path : `/${path}`}`;
}
