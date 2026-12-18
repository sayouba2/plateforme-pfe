import { Image } from 'react-native';

import search from '../assets/icons/search.png';
import sliders from '../assets/icons/sliders.png';
import briefcase from '../assets/icons/briefcase.png';
import clipboard from '../assets/icons/clipboard.png';
import folder from '../assets/icons/folder.png';
import message from '../assets/icons/message.png';
import user from '../assets/icons/user.png';
import pin from '../assets/icons/pin.png';
import calendar from '../assets/icons/calendar.png';
import arrow_right from '../assets/icons/arrow-right.png';
import arrow_left from '../assets/icons/arrow-left.png';
import chevron_right from '../assets/icons/chevron-right.png';
import chevron_down from '../assets/icons/chevron-down.png';
import document from '../assets/icons/document.png';
import upload from '../assets/icons/upload.png';
import check from '../assets/icons/check.png';
import close from '../assets/icons/close.png';
import mail from '../assets/icons/mail.png';
import lock from '../assets/icons/lock.png';
import monitor from '../assets/icons/monitor.png';
import logout from '../assets/icons/logout.png';
import alert from '../assets/icons/alert.png';

const ICONS = {
  search,
  sliders,
  briefcase,
  clipboard,
  folder,
  message,
  user,
  pin,
  calendar,
  'arrow-right': arrow_right,
  'arrow-left': arrow_left,
  'chevron-right': chevron_right,
  'chevron-down': chevron_down,
  document,
  upload,
  check,
  close,
  mail,
  lock,
  monitor,
  logout,
  alert,
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, color, size = 20 }: { name: IconName; color: string; size?: number }) {
  return (
    <Image
      source={ICONS[name]}
      style={{ width: size, height: size, tintColor: color }}
      resizeMode="contain"
      accessible={false}
      importantForAccessibility="no"
    />
  );
}
