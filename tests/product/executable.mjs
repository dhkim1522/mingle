import { strict as assert } from 'node:assert'
import { findProgram } from '../../apps/server/dist/executable.js'
import { program, zip } from './program-files.mjs'

function compound(id) {
  const file = Buffer.alloc(1536)
  file.write('d0cf11e0a1b11ae1', 'hex')
  file.writeUInt16LE(9, 30)
  file.writeUInt32LE(1, 48)
  file.write(id, 1024 + 80, 'hex')
  return file
}

export async function executables() {
  const text = Buffer.from('가상 자료')
  const find = (name, file) => findProgram(name, file.length, (start, end) => file.subarray(start, end))
  const expect = async (found, files) => {
    for (const [name, file] of files) assert.equal(await find(name, file), found, name)
  }
  const elf = Buffer.from('7f454c4602010100', 'hex')
  await expect('file', [
    ['설치.EXE', text],
    ['설치.exe. ', text],
    ['바로 가기.lnk', text],
    ...['msc', 'reg', 'iso', 'chm', 'js', 'JS. ', 'url', 'command'].map((kind) => ['자료.' + kind, text]),
    ['보고서.pdf', program()],
    ['보고서.txt', elf],
    ['여러 기기용.pdf', Buffer.from('cafebabe00000002', 'hex')],
    ['먼 머리.pdf', program(4200)],
    ['보고서.doc', compound('84100c0000000000c000000000000046')],
  ])
  await expect('zip', [
    ['이름.zip', zip([['자료/설치.exe', text]])],
    ['설정.zip', zip([['자료/설정.reg', text]])],
    ['잠긴 이름.zip', zip([['설치.exe', text]], { locked: true })],
    [
      '바꾼 이름.zip',
      zip([
        ['안내.txt', text],
        ['자료.dat', program()],
      ]),
    ],
    ['압축 안 함.zip', zip([['자료.dat', program()]], { stored: true })],
    ['여러 기기용.zip', zip([['앱', Buffer.from('cafebabe00000002', 'hex')]])],
    ['먼 머리.zip', zip([['자료.dat', program(4200)]], { stored: true })],
    ['큰 형식 이름.zip', zip([['설치.exe', text]], { large: true })],
    [
      '큰 형식 내용.zip',
      zip(
        [
          ['안내.txt', text],
          ['자료.dat', program()],
        ],
        { large: true },
      ),
    ],
    ['확장자 바꿈.xlsx', zip([['자료.dat', elf]])],
    ['앞에 덧붙임.zip', Buffer.concat([Buffer.from('PK\u0003\u0004'), zip([['자료.dat', program()]])])],
  ])
  await expect(undefined, [
    [
      '매크로.xlsm',
      zip([
        ['[Content_Types].xml', text],
        ['xl/vbaProject.bin', compound('00')],
      ]),
    ],
    [
      '한글.hwpx',
      zip([
        ['mimetype', text],
        ['Scripts/headerScripts.js', text],
      ]),
    ],
    ['한글.hwp', compound('00')],
    ['MZ세대 조사.txt', Buffer.from('MZ세대 '.repeat(100))],
    ['잠긴 자료.zip', zip([['자료.dat', program()]], { locked: true })],
    ['큰 형식 자료.zip', zip([['안내.txt', text]], { large: true })],
    ['깨진 자료.zip', Buffer.from('PK\u0003\u0004 synthetic')],
    ['끊긴 자료.zip', zip([['자료.txt', text]]).subarray(20)],
    ['짧음.txt', Buffer.from('M')],
    // A ZIP that unpacks to far more than it holds is only read at the start.
    ['부푼 자료.zip', zip(Array.from({ length: 1200 }, (_, n) => [`${n}.txt`, Buffer.alloc(200000)]))],
  ])
}
