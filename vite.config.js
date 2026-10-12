import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Предупреждение о размере бандла (~500 kB) не ошибка, не пугаем им лог сборки
  build: { chunkSizeWarningLimit: 900 },
})
