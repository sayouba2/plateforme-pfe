import { createElement, type ReactNode } from 'react'
import type { StickerSalutation } from './topbarGreeting.ts'

interface GreetingStickerProps {
  readonly sticker: StickerSalutation
}

function elementsPourSticker(sticker: StickerSalutation): readonly ReactNode[] {
  switch (sticker) {
    case 'sun':
      return [
        createElement('circle', { key: 'bg', cx: 14, cy: 14, r: 12, fill: '#FEF3C7', stroke: '#F59E0B', strokeWidth: 1.4 }),
        createElement('circle', { key: 'core', cx: 14, cy: 14, r: 5.2, fill: '#F59E0B' }),
        createElement('path', {
          key: 'rays',
          d: 'M14 5.2v2.1M14 20.7v2.1M5.2 14h2.1M20.7 14h2.1M7.8 7.8l1.5 1.5M18.7 18.7l1.5 1.5M20.2 7.8l-1.5 1.5M9.3 18.7l-1.5 1.5',
          stroke: '#D97706',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
        }),
      ]
    case 'sunrise':
      return [
        createElement('rect', { key: 'bg', x: 2, y: 2, width: 24, height: 24, rx: 8, fill: '#FFEDD5', stroke: '#FB923C', strokeWidth: 1.4 }),
        createElement('path', { key: 'sun', d: 'M8.5 18a5.5 5.5 0 0 1 11 0', fill: '#F97316' }),
        createElement('path', { key: 'rays', d: 'M14 7.2v2.2M8.3 10l1.4 1.4M19.7 10l-1.4 1.4', stroke: '#EA580C', strokeWidth: 1.8, strokeLinecap: 'round' }),
        createElement('path', { key: 'h1', d: 'M5.5 18.2h17', stroke: '#C2410C', strokeWidth: 1.8, strokeLinecap: 'round' }),
        createElement('path', { key: 'h2', d: 'M8.5 21.2h11', stroke: '#FDBA74', strokeWidth: 1.8, strokeLinecap: 'round' }),
      ]
    case 'coffee':
      return [
        createElement('rect', { key: 'bg', x: 2, y: 2, width: 24, height: 24, rx: 8, fill: '#FEF3C7', stroke: '#D97706', strokeWidth: 1.4 }),
        createElement('path', { key: 'cup', d: 'M7.5 12h9.5v5.2a3.8 3.8 0 0 1-3.8 3.8h-1.9a3.8 3.8 0 0 1-3.8-3.8V12Z', fill: '#92400E' }),
        createElement('path', { key: 'handle', d: 'M17 13.3h1.6a2.1 2.1 0 0 1 0 4.2H17', stroke: '#92400E', strokeWidth: 1.8, strokeLinecap: 'round' }),
        createElement('path', { key: 'steam', d: 'M10.2 9.4c0-1 .8-1.4.8-2.4M13.8 9.4c0-1 .8-1.4.8-2.4', stroke: '#D97706', strokeWidth: 1.6, strokeLinecap: 'round' }),
      ]
    case 'wave':
      return [
        createElement('circle', { key: 'bg', cx: 14, cy: 14, r: 12, fill: '#E0F2FE', stroke: '#0284C7', strokeWidth: 1.4 }),
        createElement('path', {
          key: 'hand',
          d: 'M10.5 14.2V9.3a1.2 1.2 0 1 1 2.4 0v3.3m0-4.1a1.2 1.2 0 1 1 2.4 0v4.1m0-3.3a1.2 1.2 0 1 1 2.4 0v3.8m0-2.1a1.15 1.15 0 1 1 2.3 0v4.3a5.2 5.2 0 0 1-5.2 5.2h-.9a4.8 4.8 0 0 1-4.6-3.4l-1.3-4.1a1.2 1.2 0 1 1 2.2-.8l.3.7',
          fill: '#FBBF24',
          stroke: '#B45309',
          strokeWidth: 1.3,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
        createElement('path', { key: 'arc', d: 'M6.4 8.8c.5-1.2 1.4-2.1 2.6-2.5', stroke: '#0284C7', strokeWidth: 1.5, strokeLinecap: 'round' }),
      ]
    case 'sunCloud':
      return [
        createElement('rect', { key: 'bg', x: 2, y: 2, width: 24, height: 24, rx: 8, fill: '#E0F2FE', stroke: '#38BDF8', strokeWidth: 1.4 }),
        createElement('circle', { key: 'sun', cx: 17.5, cy: 10.5, r: 3.8, fill: '#F59E0B' }),
        createElement('path', {
          key: 'cloud',
          d: 'M9.6 20h9a3.2 3.2 0 0 0 .3-6.4 4.5 4.5 0 0 0-8.6-1A3.4 3.4 0 0 0 9.6 20Z',
          fill: '#FFFFFF',
          stroke: '#0284C7',
          strokeWidth: 1.4,
          strokeLinejoin: 'round',
        }),
      ]
    case 'spark':
      return [
        createElement('rect', { key: 'bg', x: 2, y: 2, width: 24, height: 24, rx: 8, fill: '#EEF2FF', stroke: '#6366F1', strokeWidth: 1.4 }),
        createElement('path', {
          key: 'big',
          d: 'M12.5 6.2 14.3 11l4.8 1.8-4.8 1.8-1.8 4.8-1.8-4.8-4.8-1.8 4.8-1.8 1.8-4.8Z',
          fill: '#F59E0B',
          stroke: '#D97706',
          strokeWidth: 1.1,
          strokeLinejoin: 'round',
        }),
        createElement('path', { key: 'small', d: 'M20.2 15.6 21 17.7l2.1.8-2.1.8-.8 2.1-.8-2.1-2.1-.8 2.1-.8.8-2.1Z', fill: '#4F46E5' }),
      ]
    case 'rocket':
      return [
        createElement('circle', { key: 'bg', cx: 14, cy: 14, r: 12, fill: '#DBEAFE', stroke: '#2563EB', strokeWidth: 1.4 }),
        createElement('path', { key: 'body', d: 'M19.8 8.2c-3.4.2-6.2 1.8-8.1 4.4l3.7 3.7c2.6-1.9 4.2-4.7 4.4-8.1Z', fill: '#1D4ED8' }),
        createElement('circle', { key: 'win', cx: 15.8, cy: 12.2, r: 1.4, fill: '#EFF6FF' }),
        createElement('path', { key: 'fins', d: 'M11.7 12.6 8.5 13l2.2 2.2M15.4 16.3l-.4 3.2-2.2-2.2', stroke: '#1E40AF', strokeWidth: 1.4, strokeLinejoin: 'round' }),
        createElement('path', { key: 'flame', d: 'M9.6 18.4c-.7.7-1.9 1-2.6 1 .1-.8.4-1.9 1.1-2.6', stroke: '#F97316', strokeWidth: 1.8, strokeLinecap: 'round' }),
      ]
    case 'sunset':
      return [
        createElement('rect', { key: 'bg', x: 2, y: 2, width: 24, height: 24, rx: 8, fill: '#FCE7F3', stroke: '#EC4899', strokeWidth: 1.4 }),
        createElement('circle', { key: 'sun', cx: 14, cy: 14.5, r: 4.8, fill: '#FB923C' }),
        createElement('path', {
          key: 'hills',
          d: 'M4.5 19.5c3-2.4 6-2.4 9.5-.8 3.2 1.5 6.4 1.3 9.5-.8v3.6a2.5 2.5 0 0 1-2.5 2.5H7a2.5 2.5 0 0 1-2.5-2.5v-2Z',
          fill: '#6D28D9',
        }),
      ]
    case 'moon':
      return [
        createElement('circle', { key: 'bg', cx: 14, cy: 14, r: 12, fill: '#1E293B', stroke: '#6366F1', strokeWidth: 1.4 }),
        createElement('path', { key: 'crescent', d: 'M17.8 16.9A6.4 6.4 0 0 1 11.1 9a6.4 6.4 0 1 0 8.2 8.2c-.5.1-1 .1-1.5-.3Z', fill: '#FBBF24' }),
        createElement('path', { key: 'star', d: 'M19.2 8.2 19.9 10l1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8Z', fill: '#93C5FD' }),
      ]
  }
}

export function GreetingSticker({ sticker }: GreetingStickerProps) {
  return createElement(
    'svg',
    {
      className: 'greeting-sticker-svg',
      width: 26,
      height: 26,
      viewBox: '0 0 28 28',
      fill: 'none',
      'aria-hidden': 'true',
      focusable: 'false',
    },
    ...elementsPourSticker(sticker),
  )
}
