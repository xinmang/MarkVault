const canvas = document.querySelector('canvas')
const ctx = canvas.getContext('2d')
let scene = 0
function draw() {
  const scale = Math.min(devicePixelRatio, 2)
  canvas.width = innerWidth * scale
  canvas.height = innerHeight * scale
  ctx.scale(scale, scale)
  ctx.fillStyle = '#8472e7'
  const count = Math.min(800, (innerWidth * innerHeight) / 3400)
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = 0.2 + Math.random() * 0.45
    ctx.beginPath()
    ctx.arc(
      Math.random() * innerWidth,
      Math.random() * innerHeight,
      0.6 + Math.random(),
      0,
      Math.PI * 2
    )
    ctx.fill()
  }
  canvas.dataset.scene = String(++scene)
}
if (window.markvault.display === 'canvas') document.body.dataset.interactive = 'true'
document.querySelector('button').addEventListener('click', draw)
window.addEventListener('resize', draw)
draw()
