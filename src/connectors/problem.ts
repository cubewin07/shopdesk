import { ZodError } from 'zod';
import type { ShopProblem } from '../core/domain';
import { FormatChangedError, UnreachableError } from './registry';
import { ShopManagerError } from './shopmanager/client';

/** What an error says about the shop. `part`: what could not be read, when that is all there is to say. */
export function problemFrom(e: unknown, part: 'messages' | 'orders' | 'products'): ShopProblem {
  if (e instanceof UnreachableError) return 'unreachable';
  if (e instanceof FormatChangedError) return 'changed';
  // An answer with another `code` is the platform's own error, which says nothing about its format.
  if (e instanceof ZodError) return e.issues.some((i) => i.path[0] === 'code') ? part : 'changed';
  if (e instanceof ShopManagerError) return shopManagerProblem(e) ?? part;
  return part;
}

/** Shop Manager itself, not the shop. Null: it answered, but not this. */
export function shopManagerProblem(e: unknown): 'shopmanager_closed' | 'shopmanager_refused' | null {
  if (!(e instanceof ShopManagerError)) return null;
  return e.code === 'unreachable' ? 'shopmanager_closed' : e.code === 'unauthorized' ? 'shopmanager_refused' : null;
}
