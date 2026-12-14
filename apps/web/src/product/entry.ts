// Keep the first HTML paint independent of the product stylesheet and React bundle.
void import('./main').catch(() => {
  document.getElementById('startup')?.classList.add('failed')
})
