"""Geolonia Japanese Addresses (CC BY 4.0), Okinawa town centroids."""
import concurrent.futures, json, subprocess, urllib.parse
def fetch(name):
    url='https://geolonia.github.io/japanese-addresses/api/'+urllib.parse.quote(name)+'.json'
    return json.loads(subprocess.check_output(['curl','-fsSL','--retry','2',url]))
def read(city):
    return [[city+s["town"],s["lng"],s["lat"]] for s in fetch("ja/沖縄県/"+city) if s["lng"] and s["lat"]]
with concurrent.futures.ThreadPoolExecutor(4) as pool:
    towns=sum(pool.map(read,fetch('ja')["沖縄県"]),[])
print(len(towns))
json.dump(towns,open('addresses.json','w'),ensure_ascii=False,separators=(',',':'))
