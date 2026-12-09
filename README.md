# Centernex Dialpad (Zoho CRM için, çok müşterili)

Centernex telefon hatlarını tarayıcıda çalışan bir dialpad'e bağlar ve bu dialpad'i müşterilerin Zoho CRM'ine yerleştirir. **Tek sunucu ve tek kurulum, tüm müşterilere (GHL subaccount'larına) hizmet verir.** Yeni bir müşteri için ayrı proje kurulmaz; bir yapılandırma dosyası eklenir ve çağrılar kesilmeden canlı uygulanır.

```
 Müşteri A'nın Zoho'su (?account=acme) ─┐
 Müşteri B'nin Zoho'su (?account=beta) ─┤ açar / numara gönderir
                                        ▼
 Tarayıcı dialpad ──WSS (443)──► Caddy ──► Asterisk ──SIP/RTP──► Centernex (her temsilcinin kendi hattı)
                                  (tek Lightsail sunucusu)
```

## Müşteriler ve temsilciler

- Her müşteriye kısa bir **hesap kodu** verilir, örn. `acme`. Müşterinin tüm ayarları tek dosyada durur: `config/tenants/acme.conf`.
- Dosyada müşterinin Centernex SIP sunucusu (isteğe bağlı) ve temsilcileri bulunur. Her temsilcinin kendi Centernex SIP hesabı vardır.
- Asterisk'te her şey hesap koduyla ayrışır (`acme-1001`, `beta-1001`). Böylece iki müşteride aynı dahili numara olabilir.
- **Müşteriler birbirinden yalıtılmıştır:**
  - Bir temsilci yalnızca kendi Centernex hattından arama yapar ve yalnızca kendi hattına gelen çağrılar onda çalar.
  - Bir müşterinin dialpad şifresiyle başka müşterinin hattına girilemez.
  - Açık dialpad A müşterisinin hesabındayken B müşterisinin Zoho'sundaki "Ara" butonuna basılırsa arama yapılmaz, uyarı gösterilir.
- **Centernex şifreleri tarayıcıya hiç gitmez.** Temsilci dialpad'e dahili numarası ve ayrı bir dialpad şifresiyle girer. Hesap kodu müşterinin Zoho linkinde (`?account=acme`) bulunduğu için temsilcinin bunu yazması gerekmez.

## Klasörler

| Yol | Ne işe yarar |
|---|---|
| `web/` | Dialpad (`index.html`, `app.js`), click-to-call sayfası (`call.html`), ayarlar (`config.js`), JsSIP |
| `asterisk/` | Asterisk imajı. `genconf.sh` tüm müşterilerin yapılandırmasını üretir, `cnx-reload.sh` bunu canlı uygular |
| `caddy/Caddyfile` | HTTPS, WSS proxy, güvenlik başlıkları |
| `config/tenants/` | Müşteri dosyaları (`<hesap>.conf`; git'e girmez). Biçim için `config/tenant.example.conf` |
| `scripts/` | `new-tenant.sh`, `new-agent.sh`, `apply.sh` |
| `deploy/` | Lightsail oluşturma, sunucu hazırlama, yükleme |
| `docs/zoho-crm.md` | Müşterinin Zoho yöneticisi için kurulum adımları |

## İlk kurulum (bir kez)

### 1. Lightsail sunucusu
**AWS CLI ile** (önerilen; firewall dahil her şeyi kurar):
```bash
REGION=us-east-1 NAME=centernex-dialpad bash deploy/lightsail-create.sh
```
Bu komut ücretli kaynak oluşturur: 2 GB'lık örnek ve statik IP. Çıktıdaki **statik IP**'yi not alın.

**Konsoldan elle yapmak isterseniz:**
1. Ubuntu 24.04, 2 GB RAM'li örnek oluşturun ve "launch script" alanına `deploy/cloud-init.sh` dosyasının içeriğini yapıştırın.
2. Statik IP oluşturup örneğe bağlayın.
3. IPv4 Firewall kuralları:

| Uygulama | Protokol | Port | Kaynak |
|---|---|---|---|
| SSH | TCP | 22 | Ofis IP'niz (veya varsayılan) |
| HTTP | TCP | 80 | Her yer (sertifika için gerekli) |
| HTTPS | TCP | 443 | Her yer |
| SIP | UDP | 5060 | Centernex SIP IP'leri (bilinmiyorsa her yer) |
| RTP (ses) | UDP | 10000–10999 | Her yer |

### 2. DNS
Dialpad alt alan adınız (örn. `dialpad.centernex.com`) için statik IP'ye bir **A kaydı** oluşturun. Tüm müşteriler bu tek adresi kullanır.

### 3. Sunucu ayarları
```bash
cp .env.example .env   # DIALPAD_DOMAIN, ACME_EMAIL, PUBLIC_IP; varsayılan CENTERNEX_SIP_DOMAIN
```
`CENTERNEX_SIP_DOMAIN`, kendi SIP sunucusu belirtilmeyen müşterilerin kullandığı varsayılan sunucudur.

### 4. İlk müşteriyi ekleyip yükleme
Aşağıdaki "Yeni müşteri ekleme" adımlarını izleyin, ardından:
```bash
HOST=ubuntu@<statik-ip> KEY=~/.ssh/<lightsail-anahtari>.pem bash deploy/push.sh
```
Proje sunucuda `/opt/centernex-dialpad` klasörüne kopyalanır ve başlatılır. Betiğin sonunda tüm Centernex kayıtları listelenir; hepsi **Registered** görünmelidir.

## Yeni müşteri (subaccount) ekleme

Sunucuda, proje klasöründe (`/opt/centernex-dialpad`):

```bash
# 1) Müşteriyi oluşturun. SIP sunucusu varsayılandan farklıysa 3. parametre olarak verin.
sh scripts/new-tenant.sh acme "Acme Dental"
sh scripts/new-tenant.sh beta "Beta Realty" beta.sip.ornek.com

# 2) Temsilcileri ekleyin (her biri için o subaccount'taki Centernex SIP bilgileri)
sh scripts/new-agent.sh acme 1001 "Ayşe Yılmaz" <centernex-sip-kullanici> '<centernex-sip-sifre>'
sh scripts/new-agent.sh acme 1002 "Mehmet Kaya" <centernex-sip-kullanici> '<centernex-sip-sifre>'

# 3) Canlı uygulayın. Süren çağrılar kesilmez.
sh scripts/apply.sh
```

1. `new-agent.sh` her temsilci için dialpad şifresini üretip ekrana yazar. Bu şifreyi temsilciye güvenli bir kanaldan iletin.
2. Müşterinin Zoho yöneticisine [docs/zoho-crm.md](docs/zoho-crm.md) dosyasını ve hesap kodunu (`acme`) gönderin.

`apply.sh` önce yeni yapılandırmayı doğrular. Bir hata varsa (eksik şifre, tekrarlanan dahili vb.) hiçbir şeyi değiştirmez ve hatanın hangi dosyanın hangi satırında olduğunu yazar.

**Temsilci çıkarma veya şifre değiştirme:** `config/tenants/<hesap>.conf` içinde satırı silin veya düzenleyin, ardından `sh scripts/apply.sh`.

**Müşteriyi kaldırma:** `config/tenants/<hesap>.conf` dosyasını silin, ardından `sh scripts/apply.sh`. O müşterinin tüm hatları kapanır; diğer müşteriler etkilenmez.

## Doğrulama (her yeni müşteride)
1. `https://dialpad.centernex.com/?account=acme` adresini açın ve bir temsilciyle girin. Durum "Ready · acme · 1001" olmalı.
2. **600**'ü arayın: kendi sesinizi geri duymalısınız (mikrofon ve sunucuya giden ses yolu).
3. Bir test numarasını arayın; iki yönlü sesi ve karşı tarafta görünen numarayı kontrol edin.
4. Temsilcinin Centernex numarasını başka bir telefondan arayın; dialpad'de çalmalı.

## İşletim

```bash
cd /opt/centernex-dialpad
docker compose logs -f asterisk                                        # canlı log
docker compose exec asterisk asterisk -rx "pjsip show registrations"   # tüm Centernex kayıtları
docker compose exec asterisk asterisk -rx "pjsip show contacts"        # bağlı dialpad'ler
docker compose exec asterisk asterisk -rx "core show channels"         # süren çağrılar
```

- **Güncelleme:** yerelde değiştirip `deploy/push.sh` betiğini yeniden çalıştırın.
  - Yalnızca `web/` veya müşteri dosyaları değiştiyse hiçbir çağrı kesilmez.
  - Asterisk imajı veya `.env` değiştiyse container'lar yeniden başlar ve **tüm müşterilerin** süren çağrıları kesilir. Bunu mesai dışında yapın.
- **Yedek:** yedeklenmesi gereken yalnızca `.env` ve `config/tenants/` klasörüdür. Lightsail anlık görüntüsü (snapshot) de alabilirsiniz.
- **Kapasite:** RTP aralığı (10000–10999) yaklaşık 250 eşzamanlı çağrıya yeter. 2 GB'lık sunucu onlarca eşzamanlı çağrıyı rahat taşır. Büyüdükçe `pjsip show channels` ve CPU kullanımını izleyin, gerekirse sunucu paketini büyütün.

## Sorun giderme

| Belirti | Olası neden |
|---|---|
| Bir kayıt `Rejected` | O temsilcinin SIP kullanıcı adı/şifresi ya da müşterinin `sip_domain` değeri hatalı. Centernex subaccount'unda SIP / yazılım telefonu erişiminin açık olduğunu kontrol edin. |
| Kayıt `Unregistered`, zaman aşımı | 5060/udp firewall'da kapalı veya o subaccount farklı port bekliyor (`sip_port`). |
| Dialpad "Wrong account, extension or password" | Hesap kodu, dahili veya dialpad şifresi yanlış ya da `apply.sh` çalıştırılmadı. |
| Dialpad "Connection lost" | DNS veya sertifika henüz hazır değil: `docker compose logs caddy`. |
| Çağrı bağlanıyor ama ses yok / tek yönlü | `PUBLIC_IP` boş veya yanlış, ya da UDP 10000–10999 firewall'da kapalı. Ofis ağı UDP'yi engelliyorsa TURN sunucusu gerekir (`web/config.js` → `iceServers`). |
| 600 çalışıyor, dış arama çalışmıyor | Sorun Asterisk ile Centernex arasında: `docker compose logs asterisk` içinde SIP yanıt kodunu (403/404/488) arayın. |
| "Different account" uyarısı | Temsilcinin açık dialpad'i başka bir müşterinin hesabında. Çıkış yapıp doğru hesapla girmeli. |

## Yerelde geliştirme
```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```
Ardından `http://localhost:8080/?account=<hesap>` adresini açın. Arayüz, giriş, 600 yankı testi ve canlı yeniden yükleme yerelde çalışır. Centernex üzerinden gerçek çağrılar için sunucu kurulumu gerekir.

## Güvenlik notları
- Asterisk'in WebSocket'i yalnızca `127.0.0.1` adresini dinler; dışarıdan tek erişim yolu Caddy üzerinden WSS'tir.
- Tanımsız SIP kaynaklarından gelen çağrılar reddedilir (anonim endpoint yok). Centernex IP'lerini öğrenince 5060/udp kuralını yalnızca o IP'lere daraltın.
- Dialpad şifreleri en az 16 karakter olmalı. Yapılandırma üretici daha kısa şifreleri ve örnek dosyadaki yer tutucu değerleri kabul etmez.
- Müşteri dosyaları tüm müşterilerin Centernex SIP şifrelerini içerir. Sunucuda `chmod 600` ile korunurlar ve git'e eklenmezler. Sunucuya erişimi sınırlı tutun.
- "Keep me signed in" seçeneği dialpad şifresini tarayıcının localStorage'ında tutar. Ortak bilgisayarlarda kullanmayın.
- Dış aramalarda numara kısıtı yoktur. Uluslararası aramaları engellemek gerekiyorsa bunu Centernex subaccount limitleriyle veya `asterisk/genconf.sh` içindeki dialplan desenleriyle yapın.
- Çağrı kaydı, çağrıların Zoho'ya loglanması ve yapay zekâ transkripsiyonu bu sürümde yok (bkz. docs/zoho-crm.md → 2. aşama).
