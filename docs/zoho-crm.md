# Dialpad'i Zoho CRM'e ekleme

Bu adımlar için Zoho CRM yönetici yetkisi gerekir. Centernex size iki bilgi verir:

- **Dialpad adresi**, örn. `https://dialpad.centernex.com`
- **Hesap kodunuz**, örn. `acme`

Aşağıdaki örneklerde geçen `https://dialpad.centernex.com` ve `acme` değerlerinin yerine kendi bilgilerinizi yazın. Hesap kodu her URL'de bulunmalıdır; temsilcinin dialpad'i ve aramaları sizin hattınıza bu kodla bağlanır.

Zoho menü adları sürüme ve dile göre biraz değişebilir. Bir menüyü bulamazsanız Setup sayfasındaki arama kutusunu kullanın.

## Nasıl çalışır?

Tarayıcılar, başka bir sitenin içine gömülmüş sayfaya (iframe) mikrofon izni ancak ana sayfa açıkça verirse tanır. Zoho'nun Web Tab çerçevesi bu izni vermiyorsa dialpad bunu kendisi algılar ve **"Open dialpad window"** butonu gösterir. Bu buton dialpad'i küçük ayrı bir pencerede açar; temsilci gün boyu bu pencereyi açık tutar. Zoho çerçeveye mikrofon izni veriyorsa dialpad doğrudan sekmenin içinde çalışır. Her iki durumda da aşağıdaki kurulum aynıdır.

Tarayıcıda aynı anda tek bir dialpad etkin olur. İkinci bir sekme açılırsa "Dialpad is open elsewhere" uyarısı çıkar; böylece aynı çağrı iki sekmede birden çalmaz.

## 1. Web Tab: Dialpad sekmesi

1. **Setup → Customization → Modules and Fields → Web Tabs → New Web Tab**
2. Ayarlar:
   - **Name:** `Dialpad`
   - **URL:** `https://dialpad.centernex.com/?account=acme`
   - **Profiles:** dialpad'i kullanacak temsilcilerin profilleri
3. Kaydedin. Üst menüde **Dialpad** sekmesi görünür.

## 2. Kayıtlarda "Ara" butonu (click-to-call)

Contacts için anlatılmıştır; Leads, Accounts ve Deals için aynı adımları tekrarlayın.

1. **Setup → Customization → Modules and Fields → Contacts → Buttons** (bazı sürümlerde "Links and Buttons") **→ Create New Button**
2. Ayarlar:
   - **Button name:** `Call Mobile` (telefon alanı için ikinci bir buton: `Call Phone`)
   - **Where would you like to place the button?** `View Page` (kayıt sayfası). İsterseniz liste satırları için ayrıca `List View – Each Record` seçin.
   - **Action:** `Open a URL`
   - **URL:**
     ```
     https://dialpad.centernex.com/call.html?account=acme&number=${Contacts.Mobile}&name=${Contacts.Full Name}
     ```
     Alan adlarını elle yazmak yerine Zoho'nun **Insert Merge Field** seçicisinden Mobile (veya Phone) ve isim alanını seçin. Alan adları hesabınıza göre farklılık gösterebilir.
   - **Open in:** New Window / New Tab
   - **Profiles:** temsilci profilleri
3. Kaydedin.

**Temsilci butona bastığında:**
- Dialpad başka bir pencerede açıksa numara oraya yazılır (kişinin adıyla birlikte), yeni açılan sekme kendini kapatır. Temsilci dialpad'de **Call**'a basarak arar; isterse numarayı önce düzeltebilir.
- Açık dialpad yoksa yeni sekme dialpad'e dönüşür ve numara içinde yazılı gelir.
- En rahat kullanım: dialpad'i **Open dialpad window** ile küçük ayrı pencerede açıp Zoho'nun yanına koymak. Böylece butona basınca numara hemen yandaki pencerede görünür.
- Butona basınca aramanın beklemeden başlaması istenirse URL'nin sonuna `&autocall=1` ekleyin.

## 3. Temsilci bilgisayarında ilk kurulum (bir kerelik)

1. Chrome veya Edge kullanın.
2. Zoho'da **Dialpad** sekmesini açın. Gerekirse **Open dialpad window** butonuna basın. Tarayıcı açılır pencereyi engellerse adres çubuğundaki simgeden **zoho.com için açılır pencerelere izin verin**.
3. Centernex'in verdiği dahili numara ve dialpad şifresiyle giriş yapın (hesap kodu linkten otomatik gelir) ("Keep me signed in" işaretli kalsın).
4. Mikrofon izni sorulduğunda **İzin ver** deyin. Bildirim izni sorulursa onu da verin: dialpad arka plandayken gelen çağrılar bildirim olarak görünür.
5. **600**'ü arayıp kendi sesinizi duyduğunuzu doğrulayın.

> Gelen çağrılar yalnızca dialpad bir sekmede veya pencerede açıkken çalar. Dialpad penceresini mesai boyunca açık tutun; küçültmek sorun değildir.

## 4. İsteğe bağlı: ülke kodu (Centernex yöneticisi)

Zoho'daki numaralar `+` ve ülke kodu olmadan kayıtlıysa (örn. ABD için `(404) 555-1234`), sunucuda `web/config.js` dosyasında:
```js
defaultCountryCode: '1',
```
Bu ayarla 10 haneli numaraların önüne otomatik olarak `+1` eklenir. Bu ayar sunucudaki tüm müşteriler için geçerlidir; Centernex yöneticisi yapar. Yeniden başlatma gerekmez, temsilcilerin sayfayı yenilemesi yeterlidir.

## 2. aşama (henüz yapılmadı): Zoho'ya tam telefon entegrasyonu

Mevcut kurulum arama yapar ve çağrı alır, ancak çağrıları Zoho'ya **kaydetmez**. Zoho'nun yerleşik telefon deneyimi için sonraki adım **Zoho PhoneBridge** entegrasyonudur:

- Zoho'daki **her** telefon alanı tıklanabilir olur; buton tanımlamaya gerek kalmaz.
- Gelen çağrıda arayan numara Zoho'da aranır ve ilgili kayıt açılır.
- Her çağrı (yön, süre, sonuç) Zoho **Calls** modülüne otomatik kaydedilir.

Bunun için Zoho Developer Console'da bir PhoneBridge uzantısı ve sunucuya Zoho OAuth kullanan küçük bir servis eklenmesi gerekir. Dialpad bu aşamaya hazırdır: Zoho içinden açıldığında çağrı olaylarını (`centernex:call`: ringing / dialing / answered / ended, süreyle birlikte) Zoho çerçevesine `postMessage` ile bildirir ve `{type: 'centernex:dial', number, name}` mesajıyla arama komutu alabilir.
