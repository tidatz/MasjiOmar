"""Build private XML from environment without shell interpolation or plaintext logs."""
import os
import re
import xml.etree.ElementTree as ET

def secret(name):
    value = os.environ.get(name, '')
    if len(value) < 32 or any(ord(character) < 32 for character in value):
        raise SystemExit(f'{name} must contain at least 32 characters. Generate .env.radio first.')
    return value

host = os.environ.get('ICECAST_HOSTNAME', 'masjidomar.online')
if not re.fullmatch(r'[A-Za-z0-9.-]{1,253}', host):
    raise SystemExit('Invalid ICECAST_HOSTNAME')

root = ET.Element('icecast')
def add(parent, name, text):
    element = ET.SubElement(parent, name)
    element.text = str(text)
    return element

add(root, 'location', 'Masjid Omar Bin Khatwaab')
limits = ET.SubElement(root, 'limits')
for key, value in [('clients', 200), ('sources', 2), ('queue-size', 524288), ('client-timeout', 30), ('header-timeout', 15), ('source-timeout', 10), ('burst-on-connect', 1), ('burst-size', 65535)]:
    add(limits, key, value)
auth = ET.SubElement(root, 'authentication')
add(auth, 'source-password', secret('ICECAST_SOURCE_PASSWORD'))
add(auth, 'relay-password', secret('ICECAST_RELAY_PASSWORD'))
add(auth, 'admin-user', 'admin')
add(auth, 'admin-password', secret('ICECAST_ADMIN_PASSWORD'))
add(root, 'hostname', host)
listen = ET.SubElement(root, 'listen-socket')
add(listen, 'port', 8000)
add(listen, 'bind-address', '0.0.0.0')
add(root, 'fileserve', 1)
mount = ET.SubElement(root, 'mount', {'type': 'normal'})
add(mount, 'mount-name', '/live.mp3')
add(mount, 'stream-name', 'MasjiOmar')
add(mount, 'stream-description', 'Masjid Omar Bin Khatwaab radio')
add(mount, 'public', 0)
add(mount, 'max-listeners', 200)
paths = ET.SubElement(root, 'paths')
add(paths, 'basedir', '/usr/share/icecast2')
add(paths, 'logdir', '/var/log/icecast2')
add(paths, 'webroot', '/usr/share/icecast2/web')
add(paths, 'adminroot', '/usr/share/icecast2/admin')
logs = ET.SubElement(root, 'logging')
add(logs, 'accesslog', 'access.log')
add(logs, 'errorlog', 'error.log')
add(logs, 'loglevel', 2)
add(logs, 'logsize', 10000)
security = ET.SubElement(root, 'security')
add(security, 'chroot', 0)
config = '/tmp/masjiomar-icecast.xml'
with os.fdopen(os.open(config, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'wb') as target:
    ET.ElementTree(root).write(target, encoding='utf-8', xml_declaration=True)
os.execvp('icecast2', ['icecast2', '-c', config])
