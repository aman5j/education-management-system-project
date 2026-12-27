import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const getVendorChunk = (id) => {
  if (!id.includes('node_modules')) return undefined

  if (
    id.includes('/node_modules/react/') ||
    id.includes('/node_modules/react-dom/') ||
    id.includes('/node_modules/react-router/') ||
    id.includes('/node_modules/react-router-dom/') ||
    id.includes('/node_modules/scheduler/')
  ) {
    return 'vendor-react'
  }

  if (id.includes('/node_modules/recharts/')) {
    return 'vendor-charts'
  }

  if (
    id.includes('/node_modules/jspdf/') ||
    id.includes('/node_modules/jspdf-autotable/')
  ) {
    return 'vendor-pdf'
  }

  if (id.includes('/node_modules/xlsx/')) {
    return 'vendor-xlsx'
  }

  if (id.includes('/node_modules/fabric/')) {
    return 'vendor-fabric'
  }

  if (
    id.includes('/node_modules/react-quill-new/') ||
    id.includes('/node_modules/quill/') ||
    id.includes('/node_modules/quill-delta/')
  ) {
    return 'vendor-editor'
  }

  if (
    id.includes('/node_modules/qrcode/') ||
    id.includes('/node_modules/html5-qrcode/')
  ) {
    return 'vendor-qr'
  }

  if (id.includes('/node_modules/react-icons/')) {
    return 'vendor-icons'
  }

  return undefined
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        manualChunks(id) {
          return getVendorChunk(id.replace(/\\/g, '/'))
        },
      },
    },
  },
})
