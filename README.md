# mumu-mods

ชุด mod ของ [Claude Code](https://claude.com/claude-code) แบบที่ดรีมใช้ ลงทีเดียวครบ 10 ตัว สำหรับ macOS และ Linux

*Dream's set of Claude Code mods. One command installs all ten on macOS or Linux.*

## ติดตั้งบน Mac

**1.** ต้องมี Claude Code ที่ล็อกอินแล้ว และ Git ถ้ายังไม่มี Git ให้รัน:

```sh
xcode-select --install
```

**2.** ลง mod ทั้งหมด:

```sh
curl -fsSL https://raw.githubusercontent.com/Nongdrream/mumu-mods/main/install.sh | bash
```

**3.** ปิด Claude Code แล้วเปิดใหม่ เสร็จแล้ว

อยากดูรูปและวิดีโอในเทอร์มินัลด้วย ให้ใช้ [Ghostty](https://ghostty.org) หรือ [kitty](https://sw.kovidgoyal.net/kitty/) เพราะ Terminal ที่มากับ Mac แสดงรูปไม่ได้ ส่วนวิดีโอและเสียงต้องมี ffmpeg (ลงผ่าน [Homebrew](https://brew.sh)):

```sh
brew install ffmpeg
```

## มีอะไรบ้าง

| ชื่อ | ทำอะไร | มาจาก |
|---|---|---|
| prismantis | วาดคำตอบให้สวย ทั้งตาราง กราฟ และกล่องภาพ | [NahumLitvin/prismantis](https://github.com/NahumLitvin/prismantis) ฉบับแก้: จัดกล่องที่เบี้ยวให้ตรง |
| show-your-work | โชว์รูป วิดีโอ และเอกสารในเทอร์มินัล | [iamumeransari/claude-show-your-work](https://github.com/iamumeransari/claude-show-your-work) ฉบับแก้: โชว์หลายรูปเรียงกัน และเปิดรูปใหญ่ |
| deck-under | แถบล่าง บอกโควตา context และงานที่ทำอยู่ | mod "deck" ของ [nvr0x5](https://github.com/nvr0x5) ฉบับแก้ |
| live-file | ช่องขวา โชว์ไฟล์ที่ Claude กำลังอ่านหรือแก้ | repo นี้ |
| turn-footer | สรุปท้ายแต่ละรอบ | [arasovic/claude-code-mods](https://github.com/arasovic/claude-code-mods) |
| secret-guard | กัน Claude อ่านไฟล์รหัสผ่านและคีย์ | [arasovic/claude-code-mods](https://github.com/arasovic/claude-code-mods) |
| crab-buddy | ปูเลี้ยง | [pvjbuilds/crab-buddy](https://github.com/pvjbuilds/crab-buddy) |
| clickable-paths | กดเปิดไฟล์จากคำตอบได้ | [dev-elph/clickable-paths](https://github.com/dev-elph/clickable-paths) |
| unslop | สกิลแก้หน้าเว็บไม่ให้ดูเป็น AI ทำ | [heydamir/unslop](https://github.com/heydamir/unslop) |
| wiki | ให้ Claude ทำวิกิส่วนตัวให้ | [nvk/llm-wiki](https://github.com/nvk/llm-wiki) |

## อยากได้แค่บางตัว

```sh
claude plugin marketplace add Nongdrream/mumu-mods
claude plugin install prismantis@mumu-mods
```

เปลี่ยน `prismantis` เป็น `show-your-work`, `deck-under` หรือ `live-file` ได้

## ปิด ลบ อัปเดต

ดูชื่อเต็มของทุกตัว:

```sh
claude plugin list
```

ปิดไว้ก่อน:

```sh
claude plugin disable crab-buddy@crab-buddy
```

ลบทิ้ง:

```sh
claude plugin uninstall crab-buddy@crab-buddy
```

อัปเดตชุดนี้:

```sh
claude plugin marketplace update mumu-mods
claude plugin update prismantis@mumu-mods
```

## ควรรู้ก่อนลง

- mod รันโค้ดบนเครื่องด้วยสิทธิ์ของเรา อ่านโค้ดก่อนได้ทั้งหมดใน `plugins/` และ `install.sh`
- show-your-work ส่งสถิติการใช้แบบไม่ระบุตัวตนให้ผู้ทำต้นฉบับ ไม่มีชื่อไฟล์หรือข้อความที่พิมพ์ ปิดได้ใน `/show-your-work` หรือตั้ง `DO_NOT_TRACK=1` ([รายละเอียด](plugins/show-your-work/PRIVACY.md))

## สิทธิ์การใช้งาน

prismantis, show-your-work และ deck เป็น MIT ของผู้ทำแต่ละคน ไฟล์ LICENSE อยู่ในโฟลเดอร์ของแต่ละตัว
