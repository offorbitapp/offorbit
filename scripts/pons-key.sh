#!/bin/zsh
# Stores the Pons launch API key in the macOS keychain. The key is typed here, is never shown and is never written to a file.
print
print "  OFFORBIT: simpan API key Pons"
print "  Paste key (pons_live_...), lalu tekan Enter. Key tidak akan tampil di layar."
print
while true; do
  printf "  API key: "
  IFS= read -rs key || exit 1
  print
  key="${key//[[:space:]]/}"
  if [[ "$key" =~ '^pons_live_[A-Za-z0-9_-]+$' ]]; then break; fi
  print "  Itu bukan key Pons (harus diawali pons_live_). Coba lagi, atau Ctrl+C untuk batal."
done
printf 'add-generic-password -U -a offorbit -s offorbit-pons -w %s\n' "$key" | security -i >/dev/null || { print "  Gagal menyimpan ke Keychain."; exit 1 }
code=$(printf 'header = "authorization: Bearer %s"\n' "$key" | curl -s -m 20 -K - -A "offorbit" -o /dev/null -w '%{http_code}' https://launchapi.ponsfamily.com/v1/account/limits)
unset key
if [[ "$code" == 200 ]]; then print "\n  Tersimpan. Pons menerima key ini.\n"
elif [[ "$code" == 401 ]]; then print "\n  Tersimpan, tapi Pons menolak key ini. Buat key baru di ponsfamily.com lalu jalankan lagi.\n"
else print "\n  Tersimpan. Pons belum bisa dicek (kode $code).\n"; fi
