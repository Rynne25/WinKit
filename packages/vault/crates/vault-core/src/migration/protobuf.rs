/// Minimal wire-format reader/writer for Google Authenticator MigrationPayload protobuf.

pub fn read_varint(buf: &[u8], pos: &mut usize) -> Result<u64, String> {
    let mut result: u64 = 0;
    let mut shift: u32 = 0;
    while *pos < buf.len() {
        let byte = buf[*pos];
        *pos += 1;
        result |= ((byte & 0x7f) as u64) << shift;
        if (byte & 0x80) == 0 {
            return Ok(result);
        }
        shift += 7;
        if shift >= 64 {
            return Err("Varint overflow".to_string());
        }
    }
    Err("Unexpected EOF reading varint".to_string())
}

pub fn read_bytes<'a>(buf: &'a [u8], pos: &mut usize) -> Result<&'a [u8], String> {
    let len = read_varint(buf, pos)? as usize;
    let end = pos
        .checked_add(len)
        .ok_or_else(|| "Length overflow".to_string())?;
    if end > buf.len() {
        return Err("Unexpected EOF reading bytes".to_string());
    }
    let slice = &buf[*pos..end];
    *pos = end;
    Ok(slice)
}

pub fn skip_field(buf: &[u8], pos: &mut usize, wire_type: u64) -> Result<(), String> {
    match wire_type {
        0 => {
            read_varint(buf, pos)?;
        }
        1 => {
            *pos = pos.checked_add(8).filter(|&p| p <= buf.len()).ok_or("EOF")?;
        }
        2 => {
            read_bytes(buf, pos)?;
        }
        5 => {
            *pos = pos.checked_add(4).filter(|&p| p <= buf.len()).ok_or("EOF")?;
        }
        _ => return Err(format!("Unsupported wire type: {wire_type}")),
    }
    Ok(())
}

pub fn write_varint(out: &mut Vec<u8>, mut val: u64) {
    loop {
        let mut byte = (val & 0x7f) as u8;
        val >>= 7;
        if val != 0 {
            byte |= 0x80;
        }
        out.push(byte);
        if val == 0 {
            break;
        }
    }
}

pub fn write_tag(out: &mut Vec<u8>, field_num: u64, wire_type: u64) {
    write_varint(out, (field_num << 3) | wire_type);
}

pub fn write_bytes(out: &mut Vec<u8>, field_num: u64, data: &[u8]) {
    write_tag(out, field_num, 2);
    write_varint(out, data.len() as u64);
    out.extend_from_slice(data);
}

pub fn write_varint_field(out: &mut Vec<u8>, field_num: u64, val: u64) {
    write_tag(out, field_num, 0);
    write_varint(out, val);
}
