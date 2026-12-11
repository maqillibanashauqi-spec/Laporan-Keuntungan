import { Buffer } from 'node:buffer'
import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { env } from 'node:process'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import * as XLSX from 'xlsx'

const root = fileURLToPath(new URL('../dist/', import.meta.url))
const base = 'https://laporan-keuntungan.test/Laporan-Keuntungan/'
const date = '2026-05-05'
const earlier = '2026-05-04'
const labels = [
  'Ringkasan', 'Analisis Produk', 'Analisis Iklan', 'Laporan Laba Rugi', 'Perbandingan Periode',
  'Analisis Semua Toko', 'Impor Laporan', 'Database HPP', 'Biaya Operasional', 'Manajemen Toko',
  'Rekonsiliasi', 'Kualitas Data', 'Ekspor dan Backup', 'Pengaturan',
]

function fixture(id, name, revenue) {
  return {
    id, name,
    orders: [date, earlier].map((day, index) => ({
      order: `SYN-${index}`, lineId: 'SYN-LINE', date: day, productId: 'SKU-1',
      sku: 'SKU-1', name: 'Produk Uji', quantity: 2, returned: 0, revenue: revenue - index * 5000,
    })),
    income: [date, earlier].map((day, index) => ({ order: `SYN-${index}`, date: day, fees: 2500 })),
    ads: [date, earlier].map(day => ({ date: day, productId: 'SKU-1', spend: 1500, attributed: 12000, directGmv: 6000 })),
    costs: [{ productId: 'SKU-1', cost: 4000 }],
    expenses: [{ id: `expense-${id}`, date, name: 'Listrik uji', category: 'Listrik', amount: 1000 }],
  }
}

function orderFile() {
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['No. Pesanan', 'Status Pesanan', 'Waktu Pesanan Dibuat', 'Jumlah', 'Subtotal Pesanan', 'Nomor Referensi SKU', 'ID Baris Pesanan'],
    ['SYN-XLSX', 'Selesai', date, 3, 45000, 'SKU-XLSX', 'SYN-XLSX-LINE'],
  ]), 'orders')
  return {
    name: 'pesanan-sintetis.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }),
  }
}

const browser = await chromium.launch({
  executablePath: env.UI_CHROMIUM_PATH || undefined,
  args: env.UI_CHROMIUM_PATH ? ['--no-sandbox', '--no-zygote'] : [],
})
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.route('**/*', route => {
    const url = route.request().url()
    if (!url.startsWith(base)) return route.abort()
    return route.fulfill({ path: path.join(root, url.slice(base.length) || 'index.html') })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', error => { errors.push(error.message); console.error(error) })

  async function navigate(label) {
    if ((page.viewportSize()?.width ?? 0) <= 800) {
      await page.getByRole('button', { name: 'Buka menu navigasi' }).click()
      await page.getByRole('dialog', { name: 'Navigasi LaporanKeuntungan' }).getByRole('button', { name: label, exact: true }).click()
    } else {
      await page.getByRole('navigation', { name: 'Navigasi utama' }).getByRole('button', { name: label, exact: true }).click()
    }
    const heading = page.getByRole('heading', { level: 1 })
    assert.equal(await heading.innerText(), label === 'Ringkasan' ? 'Ringkasan keuangan' : label)
  }

  await page.goto(base)
  await page.getByRole('heading', { name: 'Siapkan toko pertama Anda' }).waitFor()
  await navigate('Ekspor dan Backup')
  const backup = { version: 1, state: {
    active: 'a', stores: [fixture('a', 'Toko Alfa', 55000), fixture('b', 'Toko Bravo', 85000)],
    sharedExpenses: [{ id: 'synthetic-shared', date, amount: 5000, name: 'Sewa uji', category: 'Sewa tempat', classification: 'operating', sharedWith: ['a', 'b'] }],
  } }
  await page.locator('input[type=file]').setInputFiles({
    name: 'backup-sintetis.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  })
  await page.getByText('Backup dipulihkan.', { exact: true }).waitFor()
  await navigate('Ringkasan')
  await page.getByRole('heading', { name: 'Tren penjualan' }).waitFor()
  await page.getByRole('heading', { name: 'Komposisi pengeluaran' }).waitFor()
  await page.getByRole('heading', { name: 'Produk merugi' }).waitFor()
  const term = page.getByLabel('Definisi Margin setelah iklan')
  await term.focus()
  await page.keyboard.press('Enter')
  await page.getByText('Keuntungan setelah iklan dibagi omzet.', { exact: true }).waitFor()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Bulanan' }).click()
  assert.equal(await page.getByRole('button', { name: 'Bulanan' }).getAttribute('aria-pressed'), 'true')
  await page.getByLabel('Tanggal mulai').fill(date)
  await page.getByLabel('Tanggal akhir').fill(date)
  await page.getByRole('button', { name: 'Perkecil sidebar' }).click()
  assert.ok(await page.locator('.app-shell').evaluate(el => el.classList.contains('sidebar-collapsed')))
  await page.getByRole('button', { name: 'Perbesar sidebar' }).click()
  assert.ok(await page.locator('.app-shell').evaluate(el => !el.classList.contains('sidebar-collapsed')))

  await navigate('Analisis Produk')
  await page.getByRole('textbox', { name: 'Cari produk' }).fill('Produk Uji')
  await page.getByLabel('Filter produk').selectOption('DATA BELUM LENGKAP')
  await page.getByLabel('Filter produk').selectOption('all')
  const detail = page.getByRole('button', { name: 'Detail Produk Uji' })
  await detail.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('dialog', { name: 'Produk Uji' }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog', { name: 'Produk Uji' }).waitFor({ state: 'hidden' })
  assert.ok(await detail.evaluate(el => document.activeElement === el))
  const hpp = page.getByLabel('HPP Produk Uji', { exact: true })
  await hpp.fill('5600')
  await hpp.blur()
  await page.getByText('HPP berhasil disimpan.', { exact: true }).waitFor()
  assert.equal(await page.getByLabel('HPP Produk Uji', { exact: true }).inputValue(), '5600')
  await page.getByRole('checkbox', { name: 'Pilih Produk Uji', exact: true }).check()
  await page.getByLabel('HPP massal', { exact: true }).fill('5700')
  await page.getByRole('button', { name: 'Simpan HPP untuk 1 produk' }).click()
  assert.equal(await page.getByLabel('HPP Produk Uji', { exact: true }).inputValue(), '5700')
  await page.getByText('Pilih kolom', { exact: true }).click()
  await page.getByRole('checkbox', { name: 'Total HPP', exact: true }).check()
  await page.getByRole('columnheader', { name: /Total HPP/ }).waitFor()
  assert.equal(await page.locator('td.sticky-product').first().evaluate(el => getComputedStyle(el).position), 'sticky')
  assert.equal(await page.locator('.analysis-scroll thead th').first().evaluate(el => getComputedStyle(el).position), 'sticky')

  await navigate('Impor Laporan')
  const actualFiles = [
    'data-private/Income.sudah dilepas.id.20261101_20261130.xlsx',
    'data-private/Order.toship.20261101_20261130.xlsx',
    'data-private/Data+Keseluruhan+Iklan+Shopee-10_11_2026-10_12_2026.csv',
    'data-private/riwayat isi saldo.csv',
  ].map(relative => path.resolve(relative))
  if (actualFiles.every(file => existsSync(file))) {
    await page.locator('#upload-reports').setInputFiles(actualFiles)
    await page.getByText('Status laporan', { exact: true }).waitFor()
    const actualStatus = await page.locator('[aria-live="polite"]').innerText()
    assert.ok(actualStatus.includes('Income.sudah dilepas'))
    assert.ok(actualStatus.includes('riwayat isi saldo.csv'))
  }
  await page.locator('#upload-reports').setInputFiles(orderFile())
  const imported = page.locator('.report-history').filter({ hasText: 'pesanan-sintetis.xlsx' })
  await imported.waitFor()
  await imported.getByRole('button', { name: 'Hapus', exact: true }).click()
  await page.getByRole('dialog', { name: 'Hapus laporan?' }).getByRole('button', { name: 'Batal' }).click()
  await imported.waitFor()
  await imported.getByRole('button', { name: 'Hapus', exact: true }).click()
  await page.getByRole('dialog', { name: 'Hapus laporan?' }).getByRole('button', { name: 'Hapus laporan', exact: true }).click()
  await imported.waitFor({ state: 'hidden' })
  await page.locator('#upload-reports').setInputFiles(orderFile())
  await imported.waitFor()

  await navigate('Pengaturan')
  await page.getByLabel('Tarif PPN iklan').fill('11')
  await page.locator('.setting-row').filter({ hasText: 'Status PPN pada biaya iklan' }).locator('select').selectOption('excluded')
  await page.getByLabel('PPN aktual iklan').fill('')

  await navigate('Biaya Operasional')
  await page.getByLabel('Tanggal', { exact: true }).fill(date)
  await page.getByLabel('Nama pengeluaran').fill('Ongkos Belanja Kain Browser')
  await page.getByLabel('Nominal (Rp)').fill('200000')
  await page.getByRole('button', { name: 'Simpan pengeluaran', exact: true }).click()
  await page.getByText('Ongkos Belanja Kain Browser', { exact: true }).waitFor()
  await page.getByLabel('Konfirmasi biaya nol dari').fill(date)
  await page.getByLabel('Konfirmasi biaya nol sampai').fill(date)
  await page.getByRole('button', { name: 'Konfirmasi Rp0 untuk periode', exact: true }).click()
  const expenseRow = page.getByText('Ongkos Belanja Kain Browser', { exact: true }).locator('xpath=ancestor::tr')
  await expenseRow.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Nama pengeluaran').fill('Ongkos Belanja Kain Browser Diedit')
  await page.getByRole('button', { name: 'Simpan pengeluaran', exact: true }).click()
  await page.getByText('Ongkos Belanja Kain Browser Diedit', { exact: true }).waitFor()
  const editedRow = page.getByText('Ongkos Belanja Kain Browser Diedit', { exact: true }).locator('xpath=ancestor::tr')
  await editedRow.getByRole('button', { name: 'Hapus', exact: true }).click()
  await page.getByRole('dialog', { name: 'Hapus pengeluaran?' }).getByRole('button', { name: 'Hapus pengeluaran', exact: true }).click()

  await navigate('Ekspor dan Backup')
  const backupDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Unduh backup', exact: true }).click()
  const backupFile = await backupDownload
  assert.equal(backupFile.suggestedFilename(), 'laporan-keuntungan-backup.json')
  for (const directory of ['dist', 'public']) {
    const names = readdirSync(path.resolve(directory))
    assert.ok(!names.some(name => /data-private|Income\\.sudah|riwayat isi saldo|Order\\.toship/i.test(name)))
  }

  await navigate('Laporan Laba Rugi')
  await page.getByRole('heading', { name: 'Laporan periode terpilih' }).waitFor()
  await page.getByText('Non-operasional dan pajak', { exact: true }).click()
  await page.getByText('Pajak tercatat', { exact: true }).waitFor()
  for (const format of ['Excel', 'PDF']) {
    const downloading = page.waitForEvent('download')
    await page.getByRole('button', { name: `Ekspor ${format}`, exact: true }).click()
    const file = await downloading
    const bytes = await readFile(await file.path())
    if (format === 'Excel') {
      const workbook = XLSX.read(bytes)
      assert.ok(workbook.SheetNames.includes('Laba Rugi'))
    }
    else assert.equal(bytes.subarray(0, 4).toString(), '%PDF')
  }
  await navigate('Analisis Iklan')
  await page.getByRole('heading', { name: 'Performa iklan per produk' }).waitFor()
  await navigate('Rekonsiliasi')
  await page.getByRole('heading', { name: 'Pembanding sumber Shopee' }).waitFor()
  await navigate('Perbandingan Periode')
  await page.getByRole('heading', { level: 1, name: 'Perbandingan Periode' }).waitFor()
  await navigate('Analisis Semua Toko')
  await page.getByRole('heading', { name: 'Analisis semua toko' }).waitFor()

  await navigate('Pengaturan')
  await page.getByLabel('Kerapatan tabel').selectOption('compact')
  await page.reload()
  await page.getByRole('heading', { name: 'Tren penjualan' }).waitFor()
  assert.equal(await page.getByLabel('Tanggal mulai').inputValue(), date)
  await page.getByLabel('Pilih toko aktif').selectOption('b')
  assert.equal(await page.getByLabel('Tanggal mulai').inputValue(), '')
  await page.getByLabel('Pilih toko aktif').selectOption('a')
  assert.equal(await page.getByLabel('Tanggal mulai').inputValue(), date)
  assert.ok(await page.locator('.app-shell').evaluate(el => el.classList.contains('density-compact')))
  await navigate('Analisis Produk')
  assert.equal(await page.getByLabel('HPP Produk Uji', { exact: true }).inputValue(), '5700')
  await page.getByRole('columnheader', { name: /Total HPP/ }).waitFor()
  await navigate('Impor Laporan')
  await imported.waitFor()

  for (const width of [1440, 1920, 768, 390]) {
    await page.setViewportSize({ width, height: 920 })
    if (width <= 800) {
      const trigger = page.getByRole('button', { name: 'Buka menu navigasi' })
      await trigger.click()
      await page.getByRole('dialog', { name: 'Navigasi LaporanKeuntungan' }).waitFor()
      await page.keyboard.press('Escape')
      await page.getByRole('dialog', { name: 'Navigasi LaporanKeuntungan' }).waitFor({ state: 'hidden' })
      assert.ok(await trigger.evaluate(el => document.activeElement === el))
    }
    for (const label of labels) {
      await navigate(label)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Overflow pada ${label} (${width}px)`)
    }
  }
  if (env.UI_CAPTURE_DIR) {
    await mkdir(env.UI_CAPTURE_DIR, { recursive: true })
    await page.setViewportSize({ width: 1440, height: 1000 })
    await navigate('Ringkasan')
    await page.screenshot({ path: path.join(env.UI_CAPTURE_DIR, 'ringkasan.png'), animations: 'disabled' })
    await navigate('Analisis Produk')
    await page.screenshot({ path: path.join(env.UI_CAPTURE_DIR, 'produk.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 390, height: 844 })
    await navigate('Ringkasan')
    await page.screenshot({ path: path.join(env.UI_CAPTURE_DIR, 'ponsel.png'), animations: 'disabled' })
  }
  assert.deepEqual(errors, [])
  console.log('UI lulus: 14 halaman pada 1440, 1920, 768, dan 390px; sidebar, filter, dialog, grafik, HPP, impor, ekspor, dan data setelah refresh.')
} finally {
  await browser.close()
}
