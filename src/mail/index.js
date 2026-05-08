'use strict';

const { MailGwService }      = require('./mailgw');
const { MailTmService }      = require('./mailtm');
const { EmailnatorService }  = require('./emailnator');

/**
 * Trả về email service theo tên.
 * @param {string} name  'mailgw' | 'mailtm' | 'emailnator'
 * @returns {{ service, label }}
 */
function getMailService(name = 'mailgw') {
    switch ((name || '').toLowerCase()) {
        case 'emailnator':
            return { service: new EmailnatorService(), label: 'Emailnator (Gmail — ít bị block nhất)' };
        case 'mailtm':
            return { service: new MailTmService(),     label: 'mail.tm (miễn phí)' };
        default:
            return { service: new MailGwService(),     label: 'mail.gw (mặc định)' };
    }
}

module.exports = { getMailService };
