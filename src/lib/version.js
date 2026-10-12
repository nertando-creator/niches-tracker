// Версия берётся из package.json: "1.1.0" показывается как v1.1
import pkg from '../../package.json'

export const APP_VERSION = 'v' + pkg.version.split('.').slice(0, 2).join('.')
